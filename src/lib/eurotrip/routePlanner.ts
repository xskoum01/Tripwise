import { getDestinationProfile, type DestinationCoordinates } from "@/lib/destinations/profiles";
import type { RoutePair } from "@/lib/discovery/routeRelevance";
import { addDays, maxDate, minDate, monthEnd, monthsCovering, overlapDays, todayIso } from "./dates";
import { isHomeAirport, placeKey, rejectStopLeg, validateJourney, type EligibilityContext } from "./eligibility";
import { coordinateLookup } from "./geo";
import { permittedReturnAirports, pickReturnLeg, returnWindow } from "./homeReturn";
import { checkInDate, maxStayNights } from "./stays";
import { styleScore } from "./style";
import type { DateWindow, EurotripCoverage, EurotripLeg, EurotripSearchRequest } from "./types";

/**
 * Eurotrip route planner — a bounded, credit-aware beam search over dated
 * one-way offers with a variable number of stops (destinations.min..max).
 *
 *   1. first legs: one-way overviews (Explore) from the selected home airports,
 *      in a fixed coverage order; overviews served from the cache are free
 *   2. per depth, a small diverse beam of partial routes is expanded with one
 *      overview of the frontier city. The same overview also lists flights to
 *      the home airports, so it can finish the route at this depth for free —
 *      routes end at different depths without extra requests
 *   3. routes still missing a flight home get one price-per-day lookup per
 *      final city (the starting airport first, other selected airports after)
 *   4. every route that has an eligible flight home becomes a journey — also
 *      when the credits ran out on the way
 *
 * The beam width per depth is derived from the remaining credits so that one
 * chain can still reach the maximum depth and fly home; partial routes that
 * cannot satisfy the stays, the trip window, the length or the budget are
 * pruned as soon as a leg is added. Pure with respect to I/O: offers come
 * from an injected EdgeProvider, every call is guarded by the credit meter.
 */

export type EdgeQuery = { from: string; window: DateWindow; preferredDate?: string };
export type RouteQuery = { from: string; to: string; window: DateWindow };
export type EdgeBatch = { legs: EurotripLeg[]; charged: number; fromCache: boolean };

export interface EdgeProvider {
  /** One-way offers from `from` to anywhere (in Europe) departing inside `window`. */
  explore(query: EdgeQuery): Promise<EdgeBatch>;
  /** One-way offers for one route, per departure day inside `window`. */
  routeFares(query: RouteQuery): Promise<EdgeBatch>;
  /** Optional: would `explore(query)` be answered from a cache, i.e. without a paid request? */
  isExploreCached?(query: EdgeQuery): Promise<boolean>;
}

/** Read-only view of the per-search credit cap (the provider spends, the planner only looks). */
export interface CreditMeter {
  readonly used: number;
  readonly remaining: number;
}

export type PlannerSettings = {
  beamWidth: number;
  /** Home airports whose first-flight overview may be a paid request (cached ones are always used). */
  maxOrigins: number;
  minHopKm: number;
  minDaysAhead: number;
  excludedRoutes: readonly RoutePair[];
};

export type PlanStop = { code: string; message: string };

export type PlanOutcome = {
  /** Complete, eligible journeys (stops + flight home), not yet ranked. */
  journeys: EurotripLeg[][];
  /** Provider coordinates of airports our metadata does not know. */
  coordinates: Record<string, DestinationCoordinates | undefined>;
  providerCalls: number;
  cacheHits: number;
  /** Partial routes kept as candidates for a flight home. */
  partialRoutes: number;
  log: string[];
  /** Which home airports the first flights were searched from. */
  coverage: EurotripCoverage;
  /** Why the search ended early (credit cap, quota, provider blocked). */
  stopped?: PlanStop;
  /** Some provider calls failed (timeouts etc.) or branches were skipped — the result may be incomplete. */
  degraded: boolean;
  /** The credit cap limited how much of the search space was explored. */
  limited: boolean;
};

/**
 * Deterministic order in which the selected home airports are searched for
 * the first flight: airports with the largest one-way networks first.
 */
export const ORIGIN_COVERAGE_ORDER = ["PRG", "VIE", "BTS", "KTW", "BRQ", "OSR", "PED"] as const;

export function orderOrigins(origins: string[]): string[] {
  const rank = (code: string) => {
    const i = (ORIGIN_COVERAGE_ORDER as readonly string[]).indexOf(code);
    return i < 0 ? ORIGIN_COVERAGE_ORDER.length : i;
  };
  return [...origins].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Errors that end the whole search (no point in further paid calls). */
const STOP_CODES = new Set(["budget_blocked", "quota_exhausted", "rate_limited", "not_configured", "auth"]);
/** Cheapest plausible one-way ticket — used to prune partial routes against the flight budget. */
export const LEG_PRICE_FLOOR_CZK = 300;
/** Final cities that get a price-per-day lookup for the flight home, beyond the beam width. */
const EXTRA_RETURN_GROUPS = 2;

type Path = { origin: string; legs: EurotripLeg[] };

class StopSearch extends Error {
  constructor(readonly stop: PlanStop) {
    super(stop.message);
  }
}

export class RoutePlanner {
  private readonly coordinates: Record<string, DestinationCoordinates | undefined> = {};
  private readonly ctx: EligibilityContext;
  private readonly log: string[] = [];
  private calls = 0;
  private cacheHits = 0;
  private degraded = false;
  private limited = false;
  /** Every partial route at a depth inside destinations.min..max (with the required stop): candidates for a flight home. */
  private readonly candidates: Path[] = [];
  /** Offers from a city to the selected home airports — from overviews and price-per-day lookups, shared by all routes. */
  private readonly homeOffers = new Map<string, EurotripLeg[]>();
  private readonly coverage: EurotripCoverage = { searched: [], cached: [], skipped: [] };

  constructor(
    private readonly request: EurotripSearchRequest,
    private readonly settings: PlannerSettings,
    private readonly provider: EdgeProvider,
    private readonly credits: CreditMeter,
    private readonly now: Date,
  ) {
    this.ctx = {
      request,
      lookup: coordinateLookup(this.coordinates),
      minHopKm: settings.minHopKm,
      excludedRoutes: settings.excludedRoutes,
      minDate: addDays(todayIso(now), settings.minDaysAhead),
    };
  }

  private get minStops(): number {
    return this.request.destinations.min;
  }

  private get maxStops(): number {
    return this.request.destinations.max;
  }

  async plan(): Promise<PlanOutcome> {
    let stopped: PlanStop | undefined;
    try {
      let frontier = await this.firstLegs();
      for (let depth = 1; depth <= this.maxStops && frontier.length > 0; depth++) {
        this.remember(frontier, depth);
        if (depth === this.maxStops) break;
        frontier = await this.expand(frontier, depth);
      }
      await this.flightsHome();
    } catch (error) {
      if (!(error instanceof StopSearch)) throw error;
      stopped = error.stop;
    }
    // Routes completed before a stop are kept — the user sees what was found.
    const journeys = this.journeys();
    if (!stopped && journeys.length === 0 && this.limited) stopped = { code: "credit_cap", message: "Vyčerpán limit jednoho hledání." };
    this.log.push(`kompletní trasy: ${journeys.length} (${[...new Set(journeys.map((j) => j.length - 1))].sort().join(", ") || "—"} destinace)`);
    return {
      journeys,
      coordinates: this.coordinates,
      providerCalls: this.calls,
      cacheHits: this.cacheHits,
      partialRoutes: this.candidates.length,
      log: this.log,
      coverage: this.coverage,
      stopped,
      degraded: this.degraded,
      limited: this.limited || Boolean(stopped),
    };
  }

  // ── Stage 1 — first legs from the home airports ──────────────────────────────

  private async firstLegs(): Promise<Path[]> {
    const { request } = this;
    const window = { from: maxDate(request.departureWindow.from, this.ctx.minDate), to: request.departureWindow.to };
    const origins = orderOrigins(request.origins);
    if (window.from > window.to) {
      this.log.push("okno odletu je celé v minulosti nebo příliš brzy");
      this.coverage.skipped = origins;
      return [];
    }
    const months = monthsCovering(window).sort((a, b) => overlapDays(window, b) - overlapDays(window, a) || a.localeCompare(b));
    // Month-major: every airport's best month before any airport's second month.
    const queries: EdgeQuery[] = [];
    for (const month of months.slice(0, 2)) {
      for (const origin of origins) {
        const part = { from: maxDate(window.from, `${month}-01`), to: minDate(window.to, monthEnd(month)) };
        queries.push({ from: origin, window: part, preferredDate: part.from === part.to ? part.from : undefined });
      }
    }

    const paths: Path[] = [];
    const paidOrigins = new Set<string>();
    const searched = new Set<string>();
    const cached = new Set<string>();
    for (const query of queries) {
      const free = (await this.provider.isExploreCached?.(query)) ?? false;
      if (!free) {
        const first = paidOrigins.size === 0;
        // Another paid overview only while one chain can still reach the maximum depth and fly home.
        const affordable = this.credits.remaining >= 1 && (first || this.credits.remaining - 1 >= this.maxStops);
        if (!affordable || (!paidOrigins.has(query.from) && paidOrigins.size >= this.settings.maxOrigins)) {
          if (!affordable) this.limited = true;
          continue;
        }
        paidOrigins.add(query.from);
      }
      const batch = await this.call(() => this.provider.explore(query), `explore ${query.from} ${query.window.from}…${query.window.to}`);
      if (batch?.fromCache || (batch && batch.charged === 0)) cached.add(query.from);
      else searched.add(query.from);
      for (const leg of batch?.legs ?? []) this.consider(paths, { origin: query.from, legs: [] }, leg);
    }
    this.coverage.searched = origins.filter((o) => searched.has(o));
    this.coverage.cached = origins.filter((o) => cached.has(o) && !searched.has(o));
    this.coverage.skipped = origins.filter((o) => !searched.has(o) && !cached.has(o));
    if (this.coverage.skipped.length > 0) this.log.push(`první let nehledán z: ${this.coverage.skipped.join(", ")}`);

    // A required destination nobody offered in the overview: ask for that route directly.
    const required = request.requiredDestination;
    const from = [...searched, ...cached][0] ?? origins[0];
    if (required && !paths.some((p) => this.isRequired(p.legs[0].to))) {
      if (this.credits.remaining - 1 >= this.minStops) {
        const batch = await this.call(() => this.provider.routeFares({ from, to: required, window }), `trasa ${from} → ${required}`);
        for (const leg of batch?.legs ?? []) this.consider(paths, { origin: from, legs: [] }, leg);
      } else this.limited = true;
    }
    this.log.push(`první let — možnosti: ${paths.length}`);
    return paths;
  }

  // ── Depths 2..max ──────────────────────────────────────────────────────────

  /**
   * Expands the frontier at `depth` by one stop: `width` branches in beam
   * order. While every branch so far came back empty, the next one is tried
   * too (there is no route yet to keep credits for).
   */
  private async expand(frontier: Path[], depth: number): Promise<Path[]> {
    const next: Path[] = [];
    const ordered = this.selectBeam(frontier, frontier.length);
    const width = this.widthFor(depth);
    let explored = 0;
    let productive = 0;
    for (const path of ordered) {
      if (explored >= width && productive > 0) break;
      if (!this.canExplore(depth)) {
        this.limited = true;
        this.log.push(`zastávka ${depth + 1}: další větve nehledány (limit jednoho hledání)`);
        break;
      }
      const window = this.exploreWindow(path, depth);
      if (!window) continue;
      const from = path.legs[path.legs.length - 1].to;
      const before = next.length;
      const batch = await this.call(() => this.provider.explore({ from, window, preferredDate: this.preferredDate(path, window) }), `explore ${from} ${window.from}…${window.to}`);
      for (const leg of batch?.legs ?? []) {
        if (this.request.origins.includes(leg.to)) this.addHomeOffer(from, leg);
        else this.consider(next, path, leg);
      }
      explored++;
      if (next.length > before || this.completes(path)) productive++;
    }
    this.log.push(`zastávka ${depth + 1} — možnosti: ${next.length}`);
    return next;
  }

  /**
   * Branches explored at `depth`: the credits left after one chain from here to
   * the maximum depth and home (one overview per depth + one flight home).
   */
  private widthFor(depth: number): number {
    const chain = this.maxStops - depth;
    return Math.max(1, Math.min(this.settings.beamWidth, this.credits.remaining - chain));
  }

  /** Can one more overview at `depth` be afforded while keeping enough to finish a route? */
  private canExplore(depth: number): boolean {
    if (this.credits.remaining < 1) return false;
    // Below the minimum depth the children still need (min − depth − 1) overviews and a flight home;
    // from the minimum depth on, one credit is kept for a flight home until some route is complete.
    const keep = depth < this.minStops ? this.minStops - depth : this.journeys().length > 0 ? 0 : 1;
    return this.credits.remaining - 1 >= keep;
  }

  private onwardWindow(path: Path): DateWindow | undefined {
    const { request } = this;
    const last = path.legs[path.legs.length - 1];
    const checkIn = checkInDate(last);
    const start = path.legs[0].date;
    // The next stop and any stops still needed to reach the minimum count.
    const reserveNights = Math.max(1, this.minStops - path.legs.length) * request.minNightsPerStop;
    const from = addDays(checkIn, request.minNightsPerStop);
    let to = minDate(addDays(checkIn, maxStayNights(request)), addDays(start, request.nights.max - reserveNights));
    if (request.latestReturn) to = minDate(to, addDays(request.latestReturn, -reserveNights));
    return from <= to ? { from, to } : undefined;
  }

  /** Onward departures and — from the minimum depth on — flights home, in one window. */
  private exploreWindow(path: Path, depth: number): DateWindow | undefined {
    const onward = depth < this.maxStops ? this.onwardWindow(path) : undefined;
    const home = depth >= this.minStops ? returnWindow(path.legs, this.request) : undefined;
    if (onward && home) return { from: minDate(onward.from, home.from), to: maxDate(onward.to, home.to) };
    return onward ?? home;
  }

  /** Balanced stays: a similar number of nights at every stop, short enough that the longest route still fits. */
  private preferredDate(path: Path, window: DateWindow): string {
    const { request } = this;
    const middle = (request.nights.min + request.nights.max) / 2;
    const stops = (this.minStops + this.maxStops) / 2;
    const target = Math.max(request.minNightsPerStop, Math.min(Math.round(middle / stops), Math.floor(request.nights.max / this.maxStops)));
    const date = addDays(checkInDate(path.legs[path.legs.length - 1]), target);
    return date < window.from ? window.from : date > window.to ? window.to : date;
  }

  // ── Flights home ─────────────────────────────────────────────────────────────

  /** Price-per-day lookups for final cities whose routes have no flight home yet. */
  private async flightsHome(): Promise<void> {
    const { request } = this;
    const pending = this.rank(this.candidates.filter((p) => !this.completes(p)));
    if (pending.length === 0) return;
    const depthsDone = new Set(this.journeys().map((j) => j.length - 1));
    // Routes of a length not found yet go first (variety of lengths); among them the deepest first —
    // shallower routes often got their flight home from an overview already — then by rank.
    const ordered = [...pending].sort((a, b) => Number(depthsDone.has(a.legs.length)) - Number(depthsDone.has(b.legs.length)) || b.legs.length - a.legs.length);
    const groups = new Map<string, Path[]>();
    for (const path of ordered) {
      const key = path.legs[path.legs.length - 1].to;
      groups.set(key, [...(groups.get(key) ?? []), path]);
    }

    const lookups: Array<RouteQuery & { primary: boolean }> = [];
    for (const [city, group] of [...groups.entries()].slice(0, this.settings.beamWidth + EXTRA_RETURN_GROUPS)) {
      const windows = group.map((p) => returnWindow(p.legs, request)).filter((w): w is DateWindow => Boolean(w));
      if (windows.length === 0) continue;
      const window = { from: windows.map((w) => w.from).sort()[0], to: windows.map((w) => w.to).sort().reverse()[0] };
      const homes = [...new Set(group.flatMap((p) => permittedReturnAirports(p.origin, request)))];
      homes.forEach((home, i) => lookups.push({ from: city, to: home, window, primary: i === 0 }));
    }
    // The starting airports first; other selected airports only with credits to spare.
    lookups.sort((a, b) => Number(b.primary) - Number(a.primary));

    for (const [index, lookup] of lookups.entries()) {
      if (this.credits.remaining < 1) {
        if (index === 0 && this.journeys().length === 0) throw new StopSearch({ code: "credit_cap", message: "Na zpáteční let už nezbyly kredity." });
        this.log.push(`návrat ${lookup.from} → ${lookup.to}: nehledán (limit jednoho hledání)`);
        continue;
      }
      const batch = await this.call(() => this.provider.routeFares(lookup), `návrat ${lookup.from} → ${lookup.to} ${lookup.window.from}…${lookup.window.to}`);
      for (const leg of batch?.legs ?? []) this.addHomeOffer(lookup.from, leg);
    }
  }

  /** Complete journeys: every candidate route with an eligible flight home. */
  private journeys(): EurotripLeg[][] {
    const journeys: EurotripLeg[][] = [];
    for (const path of this.candidates) {
      const legs = this.complete(path);
      if (legs) journeys.push(legs);
    }
    return journeys;
  }

  private complete(path: Path): EurotripLeg[] | undefined {
    const offers = this.homeOffers.get(path.legs[path.legs.length - 1].to);
    if (!offers) return undefined;
    const home = pickReturnLeg(path.origin, path.legs, offers, this.request);
    if (!home) return undefined;
    const legs = [...path.legs, home];
    return validateJourney(legs, this.ctx).length === 0 ? legs : undefined;
  }

  private completes(path: Path): boolean {
    return path.legs.length >= this.minStops && Boolean(this.complete(path));
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Routes at `depth` that may end there become candidates for a flight home. */
  private remember(paths: Path[], depth: number) {
    if (depth < this.minStops) return;
    for (const path of paths) if (this.hasRequired(path)) this.candidates.push(path);
  }

  private addHomeOffer(city: string, leg: EurotripLeg) {
    if (!this.request.origins.includes(leg.to)) return;
    const list = this.homeOffers.get(city) ?? [];
    if (!list.some((l) => l.to === leg.to && l.date === leg.date && l.priceCzk === leg.priceCzk)) list.push(leg);
    this.homeOffers.set(city, list);
  }

  /** Adds `leg` as the next stop of `path` unless a hard rule or the budget rules it out (feasibility pruning). */
  private consider(into: Path[], path: Path, leg: EurotripLeg) {
    if (leg.toCoords && !this.coordinates[leg.to]) this.coordinates[leg.to] = leg.toCoords;
    if (isHomeAirport(leg.to)) return;
    if (rejectStopLeg(path.origin, path.legs, leg, this.ctx)) return;
    const legs = [...path.legs, leg];
    const { request } = this;
    // At the maximum depth the required destination must already be on the route.
    if (legs.length === this.maxStops && !this.hasRequired({ origin: path.origin, legs })) return;
    if (request.maxFlightBudgetPerPerson !== undefined) {
      // Legs still needed: up to the minimum count of stops, plus the flight home.
      const legsLeft = Math.max(0, this.minStops - legs.length) + 1;
      if (sum({ origin: path.origin, legs }) + legsLeft * LEG_PRICE_FLOOR_CZK > request.maxFlightBudgetPerPerson) return;
    }
    into.push({ origin: path.origin, legs });
  }

  private hasRequired(path: Path): boolean {
    return !this.request.requiredDestination || path.legs.some((l) => this.isRequired(l.to));
  }

  private isRequired(code: string): boolean {
    const required = this.request.requiredDestination;
    return Boolean(required) && (code === required || placeKey(code) === placeKey(required!));
  }

  /** Partial-route score; the price counts per stop so that routes of different lengths compare fairly. */
  private partialScores(paths: Path[]): Map<Path, number> {
    const perStop = paths.map((p) => sum(p) / p.legs.length);
    const [lo, hi] = [Math.min(...perStop), Math.max(...perStop)];
    const scores = new Map<Path, number>();
    paths.forEach((path, i) => {
      const price = hi === lo ? 1 : 1 - (perStop[i] - lo) / (hi - lo);
      const appeal = path.legs.reduce((s, l) => s + (getDestinationProfile(l.to, { city: l.toCity }).appeal - 1) / 2, 0) / path.legs.length;
      const direct = path.legs.filter((l) => l.stops === 0).length / path.legs.length;
      const required = this.request.requiredDestination && this.hasRequired(path) ? 1 : 0;
      const style = this.request.style === "any" ? 0 : 0.15 * styleScore(path.legs.map((l) => l.to), this.request.style);
      scores.set(path, 0.45 * price + 0.35 * appeal + (this.request.preferDirect ? 0.2 : 0.1) * direct + style + required);
    });
    return scores;
  }

  private rank(paths: Path[]): Path[] {
    const scores = this.partialScores(paths);
    return [...paths].sort((a, b) => scores.get(b)! - scores.get(a)! || keyOf(a).localeCompare(keyOf(b)));
  }

  /**
   * Diverse beam: the best balanced route, the cheapest one, then routes that
   * add another country — each with a different frontier city.
   */
  selectBeam(paths: Path[], width: number): Path[] {
    if (paths.length <= 1) return paths;
    const scores = this.partialScores(paths);
    const ranked = this.rank(paths);
    const frontier = (p: Path) => p.legs[p.legs.length - 1].to;
    const country = (p: Path) => getDestinationProfile(frontier(p), { country: p.legs[p.legs.length - 1].toCountry }).country;
    const beam: Path[] = [ranked[0]];
    const cheapest = [...paths].sort((a, b) => sum(a) - sum(b) || keyOf(a).localeCompare(keyOf(b))).find((p) => frontier(p) !== frontier(ranked[0]));
    if (cheapest && beam.length < width) beam.push(cheapest);
    while (beam.length < width) {
      const usedCities = new Set(beam.map(frontier));
      const usedCountries = new Set(beam.map(country));
      const pick = ranked
        .filter((p) => !usedCities.has(frontier(p)))
        .map((p) => ({ p, s: scores.get(p)! + (usedCountries.has(country(p)) ? 0 : 0.2) }))
        .sort((a, b) => b.s - a.s || keyOf(a.p).localeCompare(keyOf(b.p)))[0];
      if (!pick) break;
      beam.push(pick.p);
    }
    return beam;
  }

  private async call(task: () => Promise<EdgeBatch>, label: string): Promise<EdgeBatch | undefined> {
    this.calls++;
    try {
      const batch = await task();
      if (batch.fromCache) this.cacheHits++;
      this.log.push(`${label} — nabídky: ${batch.legs.length}${batch.fromCache ? " (cache)" : batch.charged ? ` (${batch.charged} kredit)` : ""}`);
      return batch;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "unknown";
      const message = typeof error === "object" && error !== null && "userMessage" in error ? String((error as { userMessage: unknown }).userMessage) : "Poskytovatel letů neodpověděl.";
      this.log.push(`${label}: chyba ${code}`);
      if (STOP_CODES.has(code)) throw new StopSearch({ code, message });
      this.degraded = true;
      return undefined;
    }
  }
}

function sum(path: Path): number {
  return path.legs.reduce((s, l) => s + l.priceCzk, 0);
}

function keyOf(path: Path): string {
  return `${path.origin}:${path.legs.map((l) => `${l.to}@${l.date}`).join(">")}`;
}

/** Convenience wrapper. */
export function planEurotrip(request: EurotripSearchRequest, settings: PlannerSettings, provider: EdgeProvider, credits: CreditMeter, now: Date): Promise<PlanOutcome> {
  return new RoutePlanner(request, settings, provider, credits, now).plan();
}
