import { getCachedPhotos } from "@/lib/destinations/photoService";
import type { PhotoMap } from "@/lib/destinations/photos";
import { getServerEnv } from "@/lib/config/env";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { datesForDestination } from "./browse";
import { activeOffers } from "./catalogue";
import { withRelevantRoutes } from "./routeRelevance";
import { getDiscoveryConfig } from "./config";
import { withCurrentDisplay } from "./offerFactory";
import { getCatalogueRepository } from "./repository";
import type { CatalogueOffer, ScanSummary } from "./types";

/**
 * Read-side of the catalogue for pages and API routes. Pure reads from the
 * JSON store — never triggers provider searches.
 */

export type CatalogueSnapshot = {
  offers: CatalogueOffer[];
  photos: PhotoMap;
  lastScan?: ScanSummary;
  scanRunning: boolean;
  generatedAt: string;
  scanAvailability: ScanAvailability;
};

export type ScanAvailability = { allowed: boolean; reason?: string; hasPricedProvider: boolean };

export function getScanAvailability(): ScanAvailability {
  const env = getServerEnv();
  const config = getDiscoveryConfig();
  const ryanairActive = env.enableRyanairUnofficial && (process.env.NODE_ENV !== "production" || env.allowUnofficialInProduction);
  const serpapiActive = Boolean(getSerpApiConfig().apiKey) && process.env.SERPAPI_ENABLED !== "false";
  const hasPricedProvider = Boolean(serpapiActive || ryanairActive || env.travelpayoutsToken || env.kiwiApiKey || env.skyscannerApiKey || (env.duffelAccessToken && env.duffelMode === "live"));
  if (process.env.NODE_ENV === "production" && !config.allowScanInProduction) {
    return { allowed: false, reason: "Ruční obnovení je v produkčním sestavení vypnuté (ALLOW_DISCOVERY_SCAN_IN_PRODUCTION).", hasPricedProvider };
  }
  if (!hasPricedProvider) {
    return { allowed: false, reason: "Není zapnutý žádný zdroj s cenami letenek. Viz Nastavení → Zdroje dat.", hasPricedProvider };
  }
  return { allowed: true, hasPricedProvider };
}

export async function getCatalogueSnapshot(now: Date = new Date()): Promise<CatalogueSnapshot> {
  const state = await getCatalogueRepository().read();
  const config = getDiscoveryConfig();
  // Discovery presentation only: impractical regional routes are hidden here,
  // before any grouping or featured picks. Stored offers are untouched.
  const offers = withRelevantRoutes(activeOffers(state, now), config.excludedRoutes).map(withCurrentDisplay);
  const lockAge = state.scanLock ? now.getTime() - new Date(state.scanLock.startedAt).getTime() : Infinity;
  return {
    offers,
    photos: await getCachedPhotos(offers.map((offer) => offer.destinationCode)),
    lastScan: state.lastScan,
    scanRunning: lockAge < config.staleLockMinutes * 60000,
    generatedAt: now.toISOString(),
    scanAvailability: getScanAvailability(),
  };
}

/** Offer by id including expired (not yet pruned) offers — detail pages and favourites. */
export async function getOfferById(
  id: string,
  now: Date = new Date(),
): Promise<{ offer: CatalogueOffer; photos: PhotoMap; dates: CatalogueOffer[]; variants: CatalogueOffer[] } | undefined> {
  const state = await getCatalogueRepository().read();
  const stored = state.offers.find((candidate) => candidate.id === id);
  if (!stored) return undefined;
  const offer = withCurrentDisplay(stored);
  // Other currently valid dates and flight variants for the same destination (catalogue only — no API call).
  const sameDestination = activeOffers(state, now)
    .filter((o) => o.city === offer.city && o.country === offer.country)
    .map(withCurrentDisplay);
  const dates = datesForDestination(sameDestination, offer);
  const shown = new Set(dates.map((d) => d.id));
  return { offer, photos: await getCachedPhotos([offer.destinationCode]), dates, variants: sameDestination.filter((o) => !shown.has(o.id)) };
}

export async function getOffersByIds(ids: string[]): Promise<{ offers: CatalogueOffer[]; photos: PhotoMap }> {
  const wanted = new Set(ids);
  const state = await getCatalogueRepository().read();
  const offers = state.offers.filter((offer) => wanted.has(offer.id)).map(withCurrentDisplay);
  return { offers, photos: await getCachedPhotos(offers.map((offer) => offer.destinationCode)) };
}
