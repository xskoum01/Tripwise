import { checkSchedule, hasSchedule, tripTimesFrom } from "@/lib/search/schedule";
import { spansWeekend, type DurationPolicy } from "@/lib/search/durationPolicy";
import type { DateOptimizerDiagnostics, ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import type { CalendarQuery } from "@/lib/serpapi/calendar";
import type { CreditBudgetLike } from "@/lib/serpapi/client";
import { SerpApiError } from "@/lib/serpapi/errors";
import type { DateOptimizerConfig } from "./config";
import type { OptimizerJob } from "./plan";

/**
 * Executes planned Calendar jobs. Additive only: it returns extra price-only
 * offers and never removes or rewrites existing results or catalogue data.
 * Failures (timeout, quota, empty calendar) degrade to "no extra offers".
 */

export type CalendarSource = {
  /** Cached Calendar response for the query (no credit, no network). */
  peek(query: CalendarQuery): Promise<ItineraryOption[] | undefined>;
  /** Paid (or SerpApi-cached) Calendar request through the shared client. */
  fetch(query: CalendarQuery, options: { budget?: CreditBudgetLike; cacheTtlMinutes: number }): Promise<{ itineraries: ItineraryOption[]; charged: number; fromCache: boolean }>;
  /** Global monthly remainder (ledger / Account API). */
  remainingCredits(): Promise<number>;
};

export type OptimizerRun = { results: ItineraryOption[]; diagnostics: DateOptimizerDiagnostics };

function routeKey(trip: Pick<ItineraryOption, "origin" | "destinationAirportCode" | "dates">) {
  return `${trip.origin}|${trip.destinationAirportCode}|${trip.dates.depart}|${trip.dates.return}`;
}

/** Calendar dates that satisfy the request (length, window, weekend, budget), cheapest first. */
export function eligibleCalendarOffers(offers: ItineraryOption[], job: OptimizerJob, request: TravelSearchRequest, policy: DurationPolicy, limit: number, existing: Set<string>): ItineraryOption[] {
  const budget = request.maxBudget !== undefined && (request.budgetType ?? "flight") === "flight" ? request.maxBudget : undefined;
  const out: ItineraryOption[] = [];
  for (const offer of [...offers].sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0))) {
    if (out.length >= limit) break;
    if (offer.nights < policy.acceptable[0] || offer.nights > policy.acceptable[1]) continue;
    if (offer.dates.depart < job.from || offer.dates.depart > job.to) continue;
    if (policy.source === "weekend" && !spansWeekend(offer.dates.depart, offer.dates.return)) continue;
    // Weekdays and the return deadline are known from the calendar dates (times are not: unknown passes).
    if (hasSchedule(request) && checkSchedule(tripTimesFrom({ departDate: offer.dates.depart, returnDate: offer.dates.return }), request).status === "violated") continue;
    if (budget !== undefined && (offer.totalPrice ?? Infinity) > budget) continue;
    const key = routeKey(offer);
    if (existing.has(key)) continue; // same dates already known from another source
    existing.add(key);
    out.push({ ...offer, optimizedReason: job.reason });
  }
  return out;
}

export async function runDateOptimizer(
  jobs: OptimizerJob[],
  ctx: { request: TravelSearchRequest; policy: DurationPolicy; existing: ItineraryOption[]; config: DateOptimizerConfig; source: CalendarSource; budget?: CreditBudgetLike; adults?: number },
  diagnostics: DateOptimizerDiagnostics,
): Promise<OptimizerRun> {
  const { request, policy, config, source, budget } = ctx;
  const existing = new Set(ctx.existing.map(routeKey));
  const results: ItineraryOption[] = [];
  let requests = 0;
  let stop: string | undefined;

  for (const job of jobs) {
    const query: CalendarQuery = { origin: job.origin, destination: job.destination, from: job.from, to: job.to, nights: job.nights, adults: ctx.adults ?? request.adults, directOnly: request.directOnly, maxStops: request.maxStops };
    const route = { origin: job.origin, destination: job.destination, nights: job.nights, from: job.from, to: job.to, reason: job.reason };
    if (stop || requests >= config.maxCalendarRequests) {
      diagnostics.routes.push({ ...route, outcome: "skipped", offers: 0, note: stop ?? "limit dotazů na kalendář" });
      continue;
    }

    // 1) Cache first (free).
    const cached = await source.peek(query).catch(() => undefined);
    if (cached) {
      requests += 1;
      diagnostics.cacheHits += 1;
      const offers = eligibleCalendarOffers(cached, job, request, policy, config.offersPerRoute, existing);
      results.push(...offers);
      diagnostics.routes.push({ ...route, outcome: "cache", offers: offers.length });
      continue;
    }

    // 2) Budget: per-action cap and the global monthly remainder.
    if (budget && !budget.canSpend()) {
      stop = `limit kreditů na akci (${budget.maxCredits}) vyčerpán`;
      diagnostics.routes.push({ ...route, outcome: "skipped", offers: 0, note: stop });
      continue;
    }
    const remaining = await source.remainingCredits().catch(() => 0);
    if (remaining <= config.minRemainingCredits) {
      stop = `zbývá jen ${remaining} kreditů (minimum pro optimalizaci ${config.minRemainingCredits})`;
      diagnostics.routes.push({ ...route, outcome: "skipped", offers: 0, note: stop });
      continue;
    }

    // 3) Paid request.
    requests += 1;
    try {
      const res = await source.fetch(query, { budget, cacheTtlMinutes: config.cacheTtlMinutes });
      diagnostics.creditsUsed += res.charged;
      if (res.fromCache) diagnostics.cacheHits += 1;
      const offers = eligibleCalendarOffers(res.itineraries, job, request, policy, config.offersPerRoute, existing);
      results.push(...offers);
      diagnostics.routes.push({ ...route, outcome: res.itineraries.length === 0 ? "empty" : "ok", offers: offers.length });
    } catch (error) {
      const e = error instanceof SerpApiError ? error : new SerpApiError("network");
      if (e.code === "budget_blocked" || e.code === "quota_exhausted" || e.code === "rate_limited") stop = e.userMessage;
      diagnostics.routes.push({ ...route, outcome: "error", offers: 0, note: e.userMessage });
    }
  }

  if (results.length > 0) diagnostics.notes.push(`Kalendář Google Flights doplnil ${results.length} termín(ů) vhodné délky.`);
  return { results, diagnostics };
}
