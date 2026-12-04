import { placeSlug } from "./slug";
import { PUBLIC_ID_PATTERN, publicTripId } from "./publicId";

/**
 * Every public URL of the app is built here — components never assemble
 * paths by hand. Route names are English; the UI stays Czech.
 */
export const ROUTES = {
  home: "/",
  search: "/search",
  trips: "/trips",
  eurotrip: "/eurotrip",
  watchlist: "/watchlist",
  favorites: "/favorites",
  settings: "/settings",
  about: "/about",
  admin: "/admin",
} as const;

/**
 * Origin and destination airport codes of an internal offer id
 * (`origin-destination-depart-return-airline[-variant]`, see offerId.ts).
 */
function routeCodes(internalId: string): { origin: string; destination: string } | undefined {
  const [origin, destination] = internalId.split("-");
  return origin && destination && /^[a-z0-9]{3}$/i.test(origin) && /^[a-z0-9]{3}$/i.test(destination) ? { origin, destination } : undefined;
}

/** Slug of a trip: `malaga-from-brno-a8f29c41`. Depends only on the internal id. */
export function tripSlug(internalId: string): string {
  const codes = routeCodes(internalId);
  const route = codes ? `${placeSlug(codes.destination)}-from-${placeSlug(codes.origin)}` : "trip";
  return `${route}-${publicTripId(internalId)}`;
}

/** Canonical trip detail URL. Every date and flight variant has its own id, so the link restores that exact itinerary. */
export function tripPath(internalId: string): string {
  return `${ROUTES.trips}/${tripSlug(internalId)}`;
}

/** Public id (and the cosmetic route part) of a trip slug; undefined when it is not a trip slug. */
export function parseTripSlug(slug: string): { publicId: string; route: string } | undefined {
  const match = /^(?:(.*)-)?([0-9a-f]+)$/.exec(slug.toLowerCase());
  if (!match || !PUBLIC_ID_PATTERN.test(match[2])) return undefined;
  return { publicId: match[2], route: match[1] ?? "" };
}

/** What a Eurotrip URL needs: its id (8 hex, hash of the legs), the departure airport and the stops in order. */
export type EurotripRouteRef = { id: string; origin: string; stops: string[] };

/** Slug of a Eurotrip: `barcelona-milan-from-prague-1a2b3c4d`. The id alone identifies the trip. */
export function eurotripSlug(ref: EurotripRouteRef): string {
  const stops = ref.stops.map(placeSlug).filter(Boolean).join("-");
  return `${stops ? `${stops}-from-${placeSlug(ref.origin)}` : "eurotrip"}-${ref.id}`;
}

export function eurotripPath(ref: EurotripRouteRef): string {
  return `${ROUTES.eurotrip}/${eurotripSlug(ref)}`;
}

/** Id of a Eurotrip slug (the cosmetic route part is ignored); undefined when it is not one. */
export function parseEurotripSlug(slug: string): { id: string; route: string } | undefined {
  const match = /^(?:(.*)-)?([0-9a-f]{8})$/.exec(slug.toLowerCase());
  return match ? { id: match[2], route: match[1] ?? "" } : undefined;
}

export function searchPath(params: { q?: string; saved?: string } = {}): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.saved) query.set("saved", params.saved);
  const qs = query.toString();
  return qs ? `${ROUTES.search}?${qs}` : ROUTES.search;
}

/** Appends a query string (from a Next.js `searchParams` object) to a path — used by redirects to keep parameters. */
export function withQuery(path: string, searchParams: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}
