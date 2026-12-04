import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CatalogueState } from "@/lib/discovery/types";
import { emptyCatalogue, mergeItineraries } from "@/lib/discovery/catalogue";
import { itineraryFromOffer } from "@/lib/discovery/reuse";
import { catalogueMetrics, findDuplicates } from "./catalogueMetrics";

/**
 * Catalogue intelligence benchmark (offline, zero provider requests): the real
 * catalogue captured on 2026-12-04, read through the same functions as the
 * Objevuj page. Set BENCHMARK_OUT=<file> for the full report.
 */

const NOW = new Date("2026-12-04T12:00:00Z");
const fixture = JSON.parse(readFileSync(path.resolve(__dirname, "../fixtures/catalogue-2026-12-04.json"), "utf8")) as CatalogueState & { capturedAt: string };

describe("catalogue intelligence benchmark", () => {
  const metrics = catalogueMetrics(fixture, NOW);

  // Ingest replay: the same observations merged again in the order they were seen.
  const replayed = [...fixture.offers]
    .sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt))
    .reduce((state, offer) => mergeItineraries(state, [itineraryFromOffer(offer)], { now: new Date(offer.lastCheckedAt), source: "scan", ttlHours: 72 }).state, emptyCatalogue());
  const ingest = { offers: replayed.offers.length, duplicates: findDuplicates(replayed.offers).length };

  it("reports", () => {
    if (process.env.BENCHMARK_OUT) writeFileSync(process.env.BENCHMARK_OUT, JSON.stringify({ ...metrics, ingest }, null, 2));
    expect(metrics.active).toBeGreaterThan(0);
  });

  it("re-ingesting the same observations creates no duplicate trips", () => {
    expect(ingest.duplicates).toBe(0);
  });

  it("keeps discovery breadth (no offer or destination silently lost)", () => {
    expect(metrics.active).toBe(CATALOGUE_GATE.active);
    expect(metrics.shownDestinations).toBeGreaterThanOrEqual(CATALOGUE_GATE.minShownDestinations);
    expect(Object.keys(metrics.airportCoverage).length).toBeGreaterThanOrEqual(CATALOGUE_GATE.minAirports);
  });

  it("stored offers are internally consistent and not duplicated", () => {
    expect(metrics.invalid).toEqual([]);
    expect(metrics.duplicates.length).toBeLessThanOrEqual(CATALOGUE_GATE.maxDuplicates);
  });

  it("headline trips meet the recommendation rubric at the recorded rate", () => {
    expect(metrics.rubric.rate).toBeGreaterThanOrEqual(CATALOGUE_GATE.minRubricRate);
  });
});

/** Raise when the catalogue presentation improves; never lower to make a change pass. */
// Before the audit (main 102fb75): rubric 0.948, re-ingest duplicates 2. The two stored duplicates are
// historical data (left untouched); new observations no longer create them.
const CATALOGUE_GATE = { active: 194, minShownDestinations: 58, minAirports: 7, maxDuplicates: 2, minRubricRate: 1 };
