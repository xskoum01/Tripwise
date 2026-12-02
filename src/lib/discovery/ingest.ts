import type { SearchResponse } from "@/lib/search/types";
import { mergeItineraries } from "./catalogue";
import { getDiscoveryConfig } from "./config";
import { realItinerariesFromResponse } from "./eligibility";
import type { CatalogueRepository } from "./repository";

/**
 * Stores real priced results of a user search in the catalogue, so they get
 * a shareable trip detail page and price observations. Best effort: failures
 * are swallowed by the caller and never break the search itself.
 */
export async function ingestSearchResponse(repository: CatalogueRepository, response: SearchResponse, now: Date = new Date()): Promise<number> {
  const real = realItinerariesFromResponse(response);
  if (real.length === 0) return 0;
  const { offerTtlHours } = getDiscoveryConfig();
  let stored = 0;
  await repository.update((state) => {
    const result = mergeItineraries(state, real, { now, source: "search", ttlHours: offerTtlHours });
    stored = result.added + result.updated;
    return result.state;
  });
  return stored;
}
