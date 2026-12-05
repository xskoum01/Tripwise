import { getTravelpayoutsConfig, type TravelpayoutsConfig } from "@/lib/travelpayouts/config";
import type { ItineraryOption, ProviderName } from "@/lib/search/types";

/**
 * Supplementary sources: cached third-party prices (Travelpayouts / Aviasales)
 * that add coverage next to the primary providers (SerpApi, Ryanair) but must
 * never weaken them:
 *  - they never overwrite an offer another provider observed (merge),
 *  - they never raise "price drop" alerts or "lowest price of this flight"
 *    labels (a re-served cached fare is not a measured decrease),
 *  - they never decide whether the catalogue is enough to skip SerpApi,
 *  - they enter the shared catalogue only when explicitly allowed and only with
 *    a known observation time.
 */

const SUPPLEMENTARY: ReadonlySet<ProviderName> = new Set<ProviderName>(["travelpayouts"]);

export function isSupplementaryProvider(provider: ProviderName | undefined): boolean {
  return provider !== undefined && SUPPLEMENTARY.has(provider);
}

/** Decides which real priced itineraries may be stored in the shared catalogue. */
export type CatalogueAdmission = (trip: ItineraryOption) => boolean;

export function travelpayoutsAdmission(config: Pick<TravelpayoutsConfig, "catalogueEnabled">): CatalogueAdmission {
  return (trip) => {
    if (trip.provider !== "travelpayouts") return true;
    // Storage is opt-in, and an observation without a known time could never expire honestly.
    return config.catalogueEnabled && Boolean(trip.sourceDataAt);
  };
}

export function defaultCatalogueAdmission(): CatalogueAdmission {
  return travelpayoutsAdmission(getTravelpayoutsConfig());
}
