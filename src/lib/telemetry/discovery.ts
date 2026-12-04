import { activeOffers } from "@/lib/discovery/catalogue";
import type { CatalogueState } from "@/lib/discovery/types";
import { isLongHaul } from "@/lib/search/longHaul";
import type { DiscoveryCounts } from "./events";

/**
 * Discovery counts from the catalogue before and after one scan plus the step
 * yield runs the scan recorded (runs at or after `startedAt`). Pure.
 *
 * A "duplicate observation" is an offer re-confirmed by a step whose response
 * was a cache replay: since Phase 3 such replays never count as a new price
 * observation, so they only measure how much of a scan repeated known data.
 */
export function discoveryCounts(before: CatalogueState, after: CatalogueState, startedAt: string, now: Date): DiscoveryCounts {
  const knownBefore = new Set(activeOffers(before, now).map((o) => o.destinationCode));
  const activeAfter = activeOffers(after, now);
  const runs = Object.values(after.stepYield ?? {}).flatMap((history) => history.filter((run) => run.at >= startedAt));
  return {
    newDestinations: new Set(activeAfter.map((o) => o.destinationCode).filter((code) => !knownBefore.has(code))).size,
    duplicateObservations: runs.filter((run) => run.charged === 0 && run.cacheHits > 0).reduce((sum, run) => sum + run.updated, 0),
    cacheHits: runs.reduce((sum, run) => sum + run.cacheHits, 0),
    providerRequests: runs.reduce((sum, run) => sum + run.charged, 0),
    countries: new Set(activeAfter.map((o) => o.country).filter(Boolean)).size,
    longHaulOffers: activeAfter.filter((o) => isLongHaul({ origin: o.origin, destinationCode: o.destinationCode, country: o.country })).length,
  };
}
