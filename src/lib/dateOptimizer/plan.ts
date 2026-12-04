import { checkSchedule, hasSchedule, tripTimesFrom } from "@/lib/search/schedule";
import { durationSuitability, resolveDurationPolicy, usableDestinationHours, type DurationPolicy } from "@/lib/search/durationPolicy";
import { exactDatesOf } from "@/lib/serpapi/searchParams";
import type { DateOptimizerDiagnostics, ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import type { DateOptimizerConfig } from "./config";

/**
 * Deterministic triggers of the Calendar date optimiser (pure).
 *
 * Runs only when it can add something: flexible dates, a duration policy the
 * found offers do not fit, no well-suited alternative in the results or the
 * catalogue, and only for routes that already satisfy every non-duration
 * constraint (origin, dates, destination type, budget). Budget and cache are
 * checked by the executor right before each call.
 */

export type OptimizerJob = {
  origin: string;
  destination: string;
  nights: number;
  from: string;
  to: string;
  reason: string;
  /** Cheapest known price of the route (flexible trigger) — used for ordering. */
  anchorPriceCzk?: number;
};

export type CatalogueRouteOffer = { origin: string; destinationCode: string; departDate: string; nights: number };

export type PlanInput = {
  request: TravelSearchRequest;
  /** Real priced provider results (currency-normalised). */
  candidates: ItineraryOption[];
  /** Active catalogue offers (checked before any paid call). */
  catalogue: CatalogueRouteOffer[];
  /** Every constraint except the length (origin, dates, destination type, budget …). */
  matchesNonDuration: (trip: ItineraryOption) => boolean;
  config: DateOptimizerConfig;
  now: Date;
};

export type OptimizerPlan = { trigger: DateOptimizerDiagnostics["trigger"]; jobs: OptimizerJob[]; notes: string[]; policy: DurationPolicy };

const DAY_MS = 86400000;
const SUITED = 0.8;

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return isoDay(new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS));
}

function maxDate(a: string, b: string) {
  return a > b ? a : b;
}

function minDate(a: string, b: string) {
  return a < b ? a : b;
}

export function policyOf(request: TravelSearchRequest): DurationPolicy {
  return request.durationPolicy ?? resolveDurationPolicy(request, { explicitNights: request.minNights !== undefined && request.maxNights !== undefined ? [request.minNights, request.maxNights] : undefined });
}

export function suitabilityOf(trip: ItineraryOption, policy: Pick<DurationPolicy, "ideal" | "acceptable">): number {
  return durationSuitability({ nights: trip.nights, usableHours: usableDestinationHours(trip) }, policy);
}

/** Nights to query: the policy target, inside the acceptable range. */
export function targetNights(policy: DurationPolicy): number {
  return Math.min(policy.acceptable[1], Math.max(policy.acceptable[0], policy.target));
}

/** Outbound window allowed by the request (never in the past). */
export function requestWindow(request: TravelSearchRequest, now: Date): { from: string; to?: string } {
  const earliest = isoDay(new Date(now.getTime() + DAY_MS));
  // Without a requested window start a week ahead (realistic planning horizon).
  return { from: request.dateFrom ? maxDate(request.dateFrom, earliest) : addDays(earliest, 6), to: request.dateTo };
}

function catalogueCovers(catalogue: CatalogueRouteOffer[], job: Pick<OptimizerJob, "origin" | "destination" | "from" | "to">, policy: DurationPolicy, needed: number): boolean {
  const suited = catalogue.filter(
    (o) => o.origin === job.origin && o.destinationCode === job.destination && o.departDate >= job.from && o.departDate <= job.to && durationSuitability({ nights: o.nights }, policy) >= SUITED,
  );
  return suited.length >= needed;
}

export function planDateOptimization(input: PlanInput): OptimizerPlan {
  const { request, config, now } = input;
  const policy = policyOf(request);
  const notes: string[] = [];
  if (!config.enabled) return { trigger: "disabled", jobs: [], notes, policy };
  if (request.purpose === "discovery" && !config.inDiscovery) return { trigger: "disabled", jobs: [], notes: ["Optimalizace termínů se při objevování nespouští."], policy };
  if (config.maxCalendarRequests === 0) return { trigger: "disabled", jobs: [], notes, policy };
  if (exactDatesOf(request)) return { trigger: "not-needed", jobs: [], notes: ["Pevné datum — termín není co optimalizovat."], policy };
  if (request.destinationCodes?.length) return { trigger: "not-needed", jobs: [], notes: ["Konkrétní destinaci řeší vyhledávání termínů přímo."], policy };

  const window = requestWindow(request, now);
  const relevant = input.candidates.filter(input.matchesNonDuration);
  // A date "suits" when its length fits and its weekdays / return deadline fit (calendar can find such dates).
  const datedFit = (t: ItineraryOption) => !hasSchedule(request) || checkSchedule(tripTimesFrom({ departDate: t.dates.depart, returnDate: t.dates.return }), request).status !== "violated";
  const suitable = relevant.filter((t) => t.nights >= policy.acceptable[0] && t.nights <= policy.acceptable[1] && suitabilityOf(t, policy) >= SUITED && datedFit(t));
  if (suitable.length >= config.minSuitableResults) {
    return { trigger: "not-needed", jobs: [], notes: [`Nalezeno ${suitable.length} vhodných termínů — optimalizace není potřeba.`], policy };
  }

  // Promising routes: cheapest real offer per route, none of whose dates suits the policy.
  const byRoute = new Map<string, ItineraryOption[]>();
  for (const trip of relevant) {
    const key = `${trip.origin}|${trip.destinationAirportCode}`;
    byRoute.set(key, [...(byRoute.get(key) ?? []), trip]);
  }
  const nights = targetNights(policy);
  const jobs: OptimizerJob[] = [];
  for (const trips of byRoute.values()) {
    if (trips.some((t) => suitabilityOf(t, policy) >= SUITED && datedFit(t))) continue;
    const anchor = trips.reduce((best, t) => ((t.priceCzk ?? t.totalPrice ?? Infinity) < (best.priceCzk ?? best.totalPrice ?? Infinity) ? t : best));
    // Around the cheap date Google found, inside the request window.
    let from = maxDate(window.from, addDays(anchor.dates.depart, -10));
    let to = addDays(from, 30);
    if (window.to) to = minDate(to, window.to);
    if (to < from) {
      from = window.from;
      to = window.to ?? addDays(from, 30);
    }
    const job: OptimizerJob = { origin: anchor.origin, destination: anchor.destinationAirportCode, nights, from, to, reason: `levná destinace (${anchor.nights} n.) bez termínu na ${nights} n.`, anchorPriceCzk: anchor.priceCzk ?? anchor.totalPrice };
    if (catalogueCovers(input.catalogue, job, policy, 1)) {
      notes.push(`${job.origin}→${job.destination}: vhodný termín už je v katalogu.`);
      continue;
    }
    jobs.push(job);
  }
  if (jobs.length === 0) return { trigger: "no-candidates", jobs, notes, policy };

  jobs.sort((a, b) => (policy.lastMinute ? a.from.localeCompare(b.from) : 0) || (a.anchorPriceCzk ?? Infinity) - (b.anchorPriceCzk ?? Infinity) || a.destination.localeCompare(b.destination));
  return { trigger: "ran", jobs: jobs.slice(0, Math.min(config.maxRoutes, config.maxCalendarRequests)), notes, policy };
}

/** Single-route job for a specific destination with flexible dates (Google Flights date finder). */
export function routeJob(request: TravelSearchRequest, origin: string, destination: string, now: Date): OptimizerJob | undefined {
  if (exactDatesOf(request)) return undefined;
  const policy = policyOf(request);
  const window = requestWindow(request, now);
  const from = window.from;
  const to = window.to ? minDate(window.to, addDays(from, 30)) : addDays(from, 30);
  if (to < from) return undefined;
  return { origin, destination, nights: targetNights(policy), from, to, reason: "konkrétní destinace, flexibilní termín" };
}
