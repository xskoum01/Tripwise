import type { ItineraryOption } from "@/lib/search/types";
import { activeOffers, mergeItineraries } from "./catalogue";
import type { CatalogueRepository } from "./repository";
import { ScanInProgressError, ScanTooSoonError } from "./scanner";
import type { CatalogueAdmission } from "./sourcePolicy";
import type { DiscoverySupplement, SupplementRunSummary } from "./supplements/types";

/**
 * Runs one supplementary discovery source (e.g. Travelpayouts) and merges its
 * offers into the shared catalogue. Manual only: never scheduled, guarded by a
 * cooldown and by the scan lock (never runs during a SerpApi scan). Enrichment
 * (weather, trip cost) is injected so the run stays testable and offline.
 */

export type SupplementDependencies = {
  repository: CatalogueRepository;
  supplement: DiscoverySupplement;
  /** Weather + trip-cost enrichment (normalizeCurrency must already be applied or done here). */
  enrich: (trip: ItineraryOption) => Promise<ItineraryOption>;
  admit: CatalogueAdmission;
  ttlHours: number;
  cooldownMinutes: number;
  staleLockMinutes: number;
  now?: () => Date;
};

const ENRICH_CONCURRENCY = 4;

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await fn(items[index]);
      }
    }),
  );
  return out;
}

export async function runSupplement({ repository, supplement, enrich, admit, ttlHours, cooldownMinutes, staleLockMinutes, now = () => new Date() }: SupplementDependencies): Promise<SupplementRunSummary> {
  const startedAt = now();
  const state = await repository.read();
  const lockAge = state.scanLock ? startedAt.getTime() - Date.parse(state.scanLock.startedAt) : Infinity;
  if (lockAge < staleLockMinutes * 60_000) throw new ScanInProgressError();
  const last = state.supplementRuns?.[supplement.id];
  // A run that failed outright (e.g. a rejected token) stored nothing; it does not start the cooldown.
  if (last && last.status !== "failed") {
    const since = startedAt.getTime() - Date.parse(last.finishedAt);
    if (since < cooldownMinutes * 60_000) throw new ScanTooSoonError((cooldownMinutes * 60_000 - since) / 1000);
  }

  const batch = await supplement.collect(startedAt);
  const enriched = await mapLimited(batch.itineraries, ENRICH_CONCURRENCY, async (trip) => {
    try {
      return await enrich(trip);
    } catch {
      return trip; // enrichment is best effort
    }
  });

  let summary: SupplementRunSummary | undefined;
  await repository.update((current) => {
    const knownDestinations = new Set(activeOffers(current, startedAt).map((o) => o.destinationCode));
    const result = mergeItineraries(current, enriched, { now: startedAt, source: "scan", ttlHours, admit });
    const stored = enriched.filter(admit);
    summary = {
      id: supplement.id,
      startedAt: startedAt.toISOString(),
      finishedAt: now().toISOString(),
      status: batch.errors.length === 0 ? "ok" : batch.errors.length >= batch.requests ? "failed" : "partial",
      requests: batch.requests,
      received: batch.received,
      stale: batch.stale,
      kept: enriched.length,
      added: result.added,
      updated: result.updated,
      newDestinations: new Set(stored.map((t) => t.destinationAirportCode).filter((code) => !knownDestinations.has(code))).size,
      errors: batch.errors.slice(0, 10),
    };
    return { ...result.state, supplementRuns: { ...current.supplementRuns, [supplement.id]: summary } };
  });
  if (!summary) throw new Error("Supplement summary missing");
  return summary;
}
