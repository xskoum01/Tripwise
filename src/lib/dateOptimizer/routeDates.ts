import type { DateOptimizerDiagnostics, ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import type { CreditBudgetLike } from "@/lib/serpapi/client";
import type { DateOptimizerConfig } from "./config";
import { runDateOptimizer, type CalendarSource } from "./optimizer";
import { policyOf, routeJob } from "./plan";

/**
 * Date finder for a specific destination with flexible dates: one Calendar
 * request for the exact requested length (instead of Explore's coarse
 * weekend/week buckets, and beyond Explore's 6-month horizon). Returns the
 * cheapest suitable dates for the Google Flights lookup plus the calendar's
 * other good dates as price-only offers. Undefined → caller keeps its
 * existing Explore-based behaviour.
 */
export type RouteDateFinder = (request: TravelSearchRequest, origin: string, destination: string) => Promise<RouteDates | undefined>;

export type RouteDates = { dates?: { outbound: string; inbound: string }; offers: ItineraryOption[]; credits: number; cacheHits: number; note?: string };

export function calendarRouteDateFinder(deps: { config: DateOptimizerConfig; source: CalendarSource; diagnostics: DateOptimizerDiagnostics; now?: () => Date }): RouteDateFinder {
  return async (request, origin, destination) => {
    const { config, source, diagnostics } = deps;
    if (!config.enabled || config.maxCalendarRequests === 0) return undefined;
    if (request.purpose === "discovery" && !config.inDiscovery) return undefined;
    const job = routeJob(request, origin, destination, deps.now?.() ?? new Date());
    if (!job) return undefined;

    diagnostics.trigger = "ran";
    const before = { credits: diagnostics.creditsUsed, cache: diagnostics.cacheHits };
    const run = await runDateOptimizer([job], { request, policy: policyOf(request), existing: [], config: { ...config, offersPerRoute: config.offersPerRoute + 1 }, source, budget: request.creditBudget as CreditBudgetLike | undefined }, diagnostics);
    const credits = diagnostics.creditsUsed - before.credits;
    const cacheHits = diagnostics.cacheHits - before.cache;
    const best = run.results[0];
    if (!best) return credits > 0 || cacheHits > 0 ? { offers: [], credits, cacheHits, note: "Cenový kalendář Google nenašel termín požadované délky." } : undefined;
    return {
      dates: { outbound: best.dates.depart, inbound: best.dates.return },
      offers: run.results,
      credits,
      cacheHits,
      note: `Nejlevnější termín na ${job.nights} n. podle kalendáře Google Flights: ${best.dates.depart} – ${best.dates.return}.`,
    };
  };
}
