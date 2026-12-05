import type { ItineraryOption } from "@/lib/search/types";

/**
 * A supplementary discovery source: collects real priced itineraries outside
 * the SerpApi scan (no credits), to be merged into the shared catalogue under
 * the supplementary-source policy (sourcePolicy.ts).
 */
export type SupplementId = "travelpayouts";

export type SupplementBatch = {
  itineraries: ItineraryOption[];
  /** Provider requests made. */
  requests: number;
  /** Usable tickets received before selection. */
  received: number;
  /** Dropped as older than the configured age or without a known observation time. */
  stale: number;
  errors: string[];
};

export interface DiscoverySupplement {
  readonly id: SupplementId;
  readonly label: string;
  collect(now: Date): Promise<SupplementBatch>;
}

export type SupplementRunSummary = {
  id: SupplementId;
  startedAt: string;
  finishedAt: string;
  status: "ok" | "partial" | "failed";
  requests: number;
  received: number;
  stale: number;
  kept: number;
  added: number;
  updated: number;
  /** Destinations that had no active catalogue offer before this run. */
  newDestinations: number;
  errors: string[];
};
