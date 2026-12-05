import { getDestinationCoordinates } from "@/lib/destinations/profiles";
import { regionOfDestination, type WorldRegion } from "@/lib/destinations/regions";
import { DEFAULT_DURATION_RULES, type DurationPolicy } from "@/lib/search/durationPolicy";
import { REGION_SCOPES } from "@/lib/search/regionScopes";
import { haulOf, minPracticalNights, type HaulFacts } from "@/lib/search/longHaul";
import type { CatalogueOffer } from "./types";

/**
 * Geography of catalogue offers (pure, client-safe): the "Celý svět / Evropa /
 * Asie" filter, exotic-trip eligibility and long-haul helpers. The region is
 * derived from the stored country (and known coordinates) — no new field in the
 * catalogue file.
 */

/** Where a trip goes (a geographic region); "Exotika" is a trip category, see `isExoticOffer`. */
export type GeoFilter = "all" | "europe" | "asia";

export const GEO_OPTIONS: Array<[GeoFilter, string]> = [
  ["all", "Celý svět"],
  ["europe", "Evropa"],
  ["asia", REGION_SCOPES.asia.label],
];

export function regionOfOffer(offer: Pick<CatalogueOffer, "destinationCode" | "country">): WorldRegion | undefined {
  return regionOfDestination(offer.destinationCode, offer.country, getDestinationCoordinates(offer.destinationCode));
}

/**
 * Exotic trip: the destination is known to lie outside Europe. Destinations of
 * unknown region are never called exotic.
 */
export function isExoticOffer(offer: Pick<CatalogueOffer, "destinationCode" | "country">): boolean {
  const region = regionOfOffer(offer);
  return region !== undefined && region !== "europe";
}

/**
 * Europe = destination country in Europe (incl. the Canaries, Cyprus, Turkey).
 * Asie = the regions of the search scope "Asie" (Asia, the Middle East and the
 * Indian Ocean). Destinations of unknown region only show under "Celý svět".
 */
export function matchesGeo(offer: Pick<CatalogueOffer, "destinationCode" | "country">, geo: GeoFilter): boolean {
  if (geo === "all") return true;
  const region = regionOfOffer(offer);
  if (region === undefined) return false;
  return geo === "europe" ? region === "europe" : REGION_SCOPES.asia.regions.includes(region);
}

function haulFacts(offer: Pick<CatalogueOffer, "origin" | "destinationCode" | "country" | "flight">): HaulFacts {
  return { origin: offer.origin, destinationCode: offer.destinationCode, country: offer.country, flightMinutes: offer.flight.durationMinutes };
}

export function isLongHaulOffer(offer: Pick<CatalogueOffer, "origin" | "destinationCode" | "country" | "flight">): boolean {
  return haulOf(haulFacts(offer)) !== "short";
}

/** A long-haul stay shorter than is practical (e.g. 4 nights in Bangkok) is never highlighted. */
export function isImpracticallyShort(offer: Pick<CatalogueOffer, "origin" | "destinationCode" | "country" | "flight" | "nights">): boolean {
  const min = minPracticalNights(haulFacts(offer));
  return min !== undefined && offer.nights < min;
}

/** Duration policy for choosing the representative date of a destination: long-haul lengths for far trips. */
export function browsePolicyFor(offer: Pick<CatalogueOffer, "origin" | "destinationCode" | "country" | "flight">): Pick<DurationPolicy, "ideal" | "acceptable"> {
  return haulOf(haulFacts(offer)) === "far" ? DEFAULT_DURATION_RULES.longHaul : DEFAULT_DURATION_RULES.anywhere;
}
