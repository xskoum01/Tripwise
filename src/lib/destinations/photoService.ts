import { getDiscoveryConfig } from "@/lib/discovery/config";
import { dataFilePath, JsonFileStore, type DocumentStore } from "@/lib/storage/jsonFileStore";
import { hasLocalPhoto, localPhotoFor, type DestinationPhoto, type PhotoMap } from "./photos";
import { getDestinationProfile } from "./profiles";

/**
 * Server-side destination photo resolution.
 *
 * Order: local design photo → cached lookup → Wikimedia Commons lead image of
 * the Czech Wikipedia article → the destination's Wikidata image (P18) when the
 * lead image is unusable (photos only, collages/maps/PNG/SVG rejected), with
 * author + licence from the Commons file metadata. Lookups happen during
 * discovery scans (bounded), on explicit request or in the photo backfill
 * (`scripts/backfill-photos.ts`) — never on a plain page view.
 * A negative result is cached too, so we do not retry missing photos constantly.
 */

const USER_AGENT = "Tripwise/0.1 (personal travel discovery prototype)";
const TIMEOUT_MS = 6000;
const NEGATIVE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type CachedPhoto = { photo: DestinationPhoto | null; resolvedAt: string };
type PhotoCache = { version: 1; photos: Record<string, CachedPhoto> };

function isPhotoCache(value: unknown): value is PhotoCache {
  return typeof value === "object" && value !== null && (value as PhotoCache).version === 1 && typeof (value as PhotoCache).photos === "object";
}

let store: DocumentStore<PhotoCache> | undefined;
function photoStore(): DocumentStore<PhotoCache> {
  if (!store) {
    store = new JsonFileStore<PhotoCache>(dataFilePath(getDiscoveryConfig().dataDir, "destination-photos.json"), () => ({ version: 1, photos: {} }), isPhotoCache);
  }
  return store;
}

function stripHtml(value: string | undefined): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A photo file (JPEG), not a collage, map, flag, coat of arms or logo. */
function isUsablePhotoFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (!/\.(jpe?g)$/.test(lower)) return false;
  return !/(collage|montage|composite|map|mapa|flag|vlajka|coat_of_arms|znak|logo|location)/.test(lower);
}

function isUsablePhotoUrl(url: string): boolean {
  return isUsablePhotoFile(decodeURIComponent(url.split("?")[0]));
}

const MIN_PHOTO_WIDTH = 800;
const DELAY_BETWEEN_LOOKUPS_MS = 1000;

/** Wikimedia asked us to slow down — stop the current batch, do not cache a negative result. */
class RateLimitedError extends Error {}
class NotFoundError extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 429) throw new RateLimitedError("Wikimedia rate limit");
  if (res.status === 404) throw new NotFoundError("not found");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

type WikiSummary = { originalimage?: { source: string; width: number }; title?: string; wikibase_item?: string };
type CommonsResponse = {
  query?: {
    pages?: Record<
      string,
      {
        imageinfo?: Array<{
          thumburl?: string;
          descriptionurl?: string;
          width?: number;
          extmetadata?: Record<string, { value?: string }>;
        }>;
      }
    >;
  };
};
type WikidataClaims = { claims?: { P18?: Array<{ mainsnak?: { datavalue?: { value?: unknown } } }> } };

/** Commons file name of the article's lead image, when it is a usable photo. */
function leadImageFile(summary: WikiSummary): string | undefined {
  const original = summary.originalimage;
  if (!original || original.width < MIN_PHOTO_WIDTH || !isUsablePhotoUrl(original.source)) return undefined;
  // Lead images are often served as thumbnails ("…/thumb/a/ab/Name.jpg/3840px-Name.jpg");
  // strip the size prefix to get the Commons file name.
  return decodeURIComponent(original.source.split("?")[0].split("/").pop() ?? "").replace(/^\d+px-/, "") || undefined;
}

const MAX_WIKIDATA_CANDIDATES = 3;

/**
 * The destination's representative images on Wikidata (P18), usable photo files
 * only. City articles often lead with a collage (Bangkok, Dubai, Hanoi); P18 is
 * a single photo.
 */
async function wikidataImageFiles(entity: string | undefined): Promise<string[]> {
  if (!entity || !/^Q\d+$/.test(entity)) return [];
  const url = new URL("https://www.wikidata.org/w/api.php");
  url.searchParams.set("action", "wbgetclaims");
  url.searchParams.set("format", "json");
  url.searchParams.set("entity", entity);
  url.searchParams.set("property", "P18");
  const claims = await getJson<WikidataClaims>(url.toString());
  return (claims.claims?.P18 ?? [])
    .map((claim) => claim.mainsnak?.datavalue?.value)
    .filter((value): value is string => typeof value === "string" && isUsablePhotoFile(value))
    .slice(0, MAX_WIKIDATA_CANDIDATES);
}

/** The Commons file as a destination photo: licence known, wide enough, served from an allowed host. */
async function commonsPhoto(fileName: string, alt: string): Promise<DestinationPhoto | null> {
  const commonsUrl = new URL("https://commons.wikimedia.org/w/api.php");
  commonsUrl.searchParams.set("action", "query");
  commonsUrl.searchParams.set("format", "json");
  commonsUrl.searchParams.set("prop", "imageinfo");
  commonsUrl.searchParams.set("iiprop", "url|size|extmetadata");
  commonsUrl.searchParams.set("iiurlwidth", "1280");
  commonsUrl.searchParams.set("titles", `File:${fileName}`);
  const commons = await getJson<CommonsResponse>(commonsUrl.toString());
  const info = Object.values(commons.query?.pages ?? {})[0]?.imageinfo?.[0];
  const meta = info?.extmetadata ?? {};
  const license = stripHtml(meta.LicenseShortName?.value);
  const author = stripHtml(meta.Artist?.value) || "neznámý autor";
  if (!info?.thumburl || !license) return null; // no licence info → do not use
  if (info.width !== undefined && info.width < MIN_PHOTO_WIDTH) return null;
  if (!isAllowedImageHost(info.thumburl)) return null; // must match next.config images.remotePatterns

  return {
    src: info.thumburl,
    alt,
    kind: "wikimedia",
    credit: {
      author: author.slice(0, 120),
      license,
      licenseUrl: meta.LicenseUrl?.value,
      sourceUrl: info.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName)}`,
    },
  };
}

/**
 * Summary of the destination's article: Czech Wikipedia first; provider-named
 * destinations ("Taipei City") without a Czech article fall back to English.
 */
async function articleSummary(title: string): Promise<WikiSummary> {
  const path = encodeURIComponent(title.replace(/ /g, "_"));
  try {
    return await getJson<WikiSummary>(`https://cs.wikipedia.org/api/rest_v1/page/summary/${path}`);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    return getJson<WikiSummary>(`https://en.wikipedia.org/api/rest_v1/page/summary/${path}`);
  }
}

async function lookupWikimediaPhoto(code: string, hint?: DestinationHint): Promise<DestinationPhoto | null> {
  // Airports unknown to the registry are named only by the catalogue offer ("Beijing", "Kolkata").
  const profile = getDestinationProfile(code, hint);
  const title = profile.wikiTitle ?? profile.city;
  if (!title || title === code) return null;

  const summary = await articleSummary(title);
  const alt = `${profile.city}, ${profile.country}`;
  const lead = leadImageFile(summary);
  const fromLead = lead ? await commonsPhoto(lead, alt) : null;
  if (fromLead) return fromLead;
  // The first candidate that passes the Commons checks (licence, width) wins.
  for (const file of await wikidataImageFiles(summary.wikibase_item)) {
    if (file === lead) continue;
    const photo = await commonsPhoto(file, alt);
    if (photo) return photo;
  }
  return null;
}

/** Hosts allowed in next.config.ts → images.remotePatterns. */
const ALLOWED_IMAGE_HOSTS = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);

function isAllowedImageHost(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && ALLOWED_IMAGE_HOSTS.has(parsed.hostname) && parsed.pathname.startsWith("/wikipedia/commons/");
  } catch {
    return false;
  }
}

function isFresh(entry: CachedPhoto | undefined, retryNegativeBefore?: string): boolean {
  if (!entry) return false;
  if (entry.photo) return true;
  if (retryNegativeBefore && entry.resolvedAt < retryNegativeBefore) return false;
  return Date.now() - new Date(entry.resolvedAt).getTime() < NEGATIVE_TTL_MS;
}

/** Photos for the given codes from local assets and the cache only (no network). */
export async function getCachedPhotos(codes: string[]): Promise<PhotoMap> {
  const cache = await photoStore().read();
  const map: PhotoMap = {};
  for (const code of new Set(codes)) {
    const local = localPhotoFor(code);
    const cached = cache.photos[code]?.photo;
    if (local) map[code] = local;
    else if (cached && isAllowedImageHost(cached.src)) map[code] = cached;
  }
  return map;
}

export type PendingOptions = {
  /** Negative results resolved before this time (ISO) are looked up again, e.g. after the lookup improved. */
  retryNegativeBefore?: string;
};

/** Codes that still need a lookup: no local photo and no fresh cache entry. */
export async function pendingPhotoLookups(codes: string[], options: PendingOptions = {}): Promise<string[]> {
  const cache = await photoStore().read();
  return [...new Set(codes)].filter((code) => !hasLocalPhoto(code) && !isFresh(cache.photos[code], options.retryNegativeBefore));
}

/** What the catalogue knows about a destination, for airports missing from the registry. */
export type DestinationHint = { city?: string; country?: string };

export type ResolveOptions = PendingOptions & {
  /** Pause between lookups; longer pauses keep a large backfill under Wikimedia's rate limit. */
  delayMs?: number;
  /** City/country per airport code, e.g. from catalogue offers. */
  hints?: Record<string, DestinationHint>;
};

/**
 * Resolves photos for codes that are not cached yet, at most `limit` network
 * lookups per call, sequentially (polite to Wikimedia). Returns the full map.
 */
export async function resolvePhotos(codes: string[], limit: number, options: ResolveOptions = {}): Promise<PhotoMap> {
  const unique = [...new Set(codes)];
  const missing = (await pendingPhotoLookups(unique, options)).slice(0, limit);
  const delayMs = options.delayMs ?? DELAY_BETWEEN_LOOKUPS_MS;

  if (missing.length > 0) {
    const resolved: Record<string, CachedPhoto> = {};
    for (const [index, code] of missing.entries()) {
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      let photo: DestinationPhoto | null = null;
      try {
        photo = await lookupWikimediaPhoto(code, options.hints?.[code]);
      } catch (error) {
        if (error instanceof RateLimitedError) break; // retry on a later scan/request
        photo = null;
      }
      resolved[code] = { photo, resolvedAt: new Date().toISOString() };
    }
    await photoStore().update((current) => ({ ...current, photos: { ...current.photos, ...resolved } }));
  }

  return getCachedPhotos(unique);
}
