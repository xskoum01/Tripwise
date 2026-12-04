import { getDestinationProfile, type DestinationCoordinates } from "@/lib/destinations/profiles";
import type { RoutePair } from "@/lib/discovery/routeRelevance";
import { addDays, maxDate, minDate, monthEnd, monthsCovering, overlapDays, todayIso } from "./dates";
import { placeKey, rejectStopLeg, validateJourney, type EligibilityContext } from "./eligibility";
import { coordinateLookup } from "./geo";
import { permittedReturnAirports, pickReturnLeg, returnWindow } from "./homeReturn";
import { checkInDate, maxStayNights } from "./stays";
import type { DateWindow, EurotripLeg, EurotripSearchRequest } from "./types";

/**
 * Eurotrip route planner — a bounded beam search over dated one-way offers.
 *
 *   1. first legs: one-way offers from the departure airports (Explore, per month of the window)
 *   2. keep a small, diverse beam of partial routes (balanced pick, cheapest, other countries)
 *   3. expand each frontier city with one-way offers departing after the minimum stay
 *   4. flight home: one price-per-day lookup per final city and home airport
 *
 * Pure with respect to I/O: offers come from an injected EdgeProvider and
 * every provider call is guarded by the injected credit meter, so the planner
 * is fully testable with recorded or synthetic offers.
 */

export type EdgeQuery = { from: string; window: DateWindow; preferredDate?: string };
export type RouteQuery = { from: string; to: string; window: DateWindow };
export type EdgeBatch = { legs: EurotripLeg[]; charged: number; fromCache: boolean };

export interface EdgeProvider {
  /** One-way offers from `from` to anywhere (in Europe) departing inside `window`. */
  explore(query: EdgeQuery): Promise<EdgeBatch>;
  /** One-way offers for one route, per departure day inside `window`. */
  routeFares(query: RouteQuery): Promise<EdgeBatch>;
}

/** Read-only view of the per-search credit cap (the provider spends, the planner only looks). */
export interface CreditMeter {
  readonly used: number;
  readonly remaining: number;
}

export type PlannerSettings = {
  beamWidth: number;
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
  log: string[];
  /** Why the search ended early (credit cap, quota, provider blocked). */
  stopped?: PlanStop;
  /** Some provider calls failed (timeouts etc.) — the result may be incomplete. */
  degraded: boolean;
};

/** Errors that end the whole search (no point in further paid calls). */
const STOP_CODES = new Set(["budget_blocked", "quota_exhausted", "rate_limited", "not_configured", "auth"]);
/** Cheapest plausible one-way ticket — used to prune partial routes against the flight budget. */
const LEG_PRICE_FLOOR_CZK = 300;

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

  async plan(): Promise<PlanOutcome> {
    let stopped: PlanStop | undefined;
    let journeys: EurotripLeg[][] = [];
    try {
      let frontier = await this.firstLegs();
      const expansions = this.request.destinations - 1;
      for (let stage = 1; stage <= expansions && frontier.length > 0; stage++) {
        const last = stage === expansions;
        const next = await this.expand(this.selectBeam(frontier, this.settings.beamWidth), stage, last);
        frontier = next;
      }
      journeys = await this.flightsHome(frontier);
    } catch (error) {
      if (!(error instanceof StopSearch)) throw error;
      stopped = error.stop;
    }
    return { journeys, coordinates: this.coordinates, providerCalls: this.calls, cacheHits: this.cacheHits, log: this.log, stopped, degraded: this.degraded };
  }

  // ── Stage 1 ────────────────────────────────────────────────────────────────

  private async firstLegs(): Promise<Path[]> {
    const { request } = this;
    const window = { from: maxDate(request.departureWindow.from, this.ctx.minDate), to: request.departureWindow.to };
    if (window.from > window.to) {
      this.log.push("okno odletu je celé v minulosti nebo příliš brzy");
      return [];
    }
    const months = monthsCovering(window).sort((a, b) => overlapDays(window, b) - overlapDays(window, a));
    const origins = request.origins.slice(0, this.settings.maxOrigins);
    const queries: EdgeQuery[] = [];
    for (const month of months.slice(0, 2)) {
      for (const origin of origins) {
        const part = { from: maxDate(window.from, `${month}-01`), to: minDate(window.to, monthEnd(month)) };
        queries.push({ from: origin, window: part, preferredDate: part.from === part.to ? part.from : undefined });
      }
    }

    const paths: Path[] = [];
    const reserve = this.reserveAfter(0);
    for (const [index, query] of queries.entries()) {
      if (index > 0 && this.credits.remaining - reserve < 1) {
        this.log.push(`první let: další dotazy vynechány kvůli limitu kreditů (${query.from})`);
        continue;
      }
      const batch = await this.call(() => this.provider.explore(query), `explore ${query.from} ${query.window.from}…${query.window.to}`);
      for (const leg of batch?.legs ?? []) this.consider(paths, { origin: query.from, legs: [] }, leg, false);
    }

    // A required destination nobody offered in the overview: ask for that route directly.
    const required = request.requiredDestination;
    if (required && !paths.some((p) => this.isRequired(p.legs[0].to)) && this.credits.remaining - reserve >= 1) {
      const batch = await this.call(() => this.provider.routeFares({ from: origins[0], to: required, window }), `trasa ${origins[0]} → ${required}`);
      for (const leg of batch?.legs ?? []) this.consider(paths, { origin: origins[0], legs: [] }, leg, false);
    }
    this.log.push(`první let — možnosti: ${paths.length}`);
    return paths;
  }

  // ── Stages 2..n ────────────────────────────────────────────────────────────

  private async expand(beam: Path[], stage: number, lastStop: boolean): Promise<Path[]> {
    const next: Path[] = [];
    const reserve = this.reserveAfter(stage);
    for (const [index, path] of beam.entries()) {
      const window = this.onwardWindow(path);
      if (!window) continue;
      // While every earlier branch came back empty there is no route to keep
      // credits for: one credit for the flight home is enough to try the next.
      const needed = next.length > 0 ? reserve : this.minimalReserveAfter(stage);
      if (index > 0 && this.credits.remaining - needed < 1) {
        this.log.push(`zastávka ${stage + 1}: větev ${path.legs[path.legs.length - 1].to} vynechána kvůli limitu kreditů`);
        continue;
      }
      if (this.credits.remaining < 1) throw new StopSearch({ code: "credit_cap", message: "Vyčerpán limit kreditů pro jedno hledání." });
      const from = path.legs[path.legs.length - 1].to;
      const batch = await this.call(() => this.provider.explore({ from, window, preferredDate: this.preferredDate(path, window) }), `explore ${from} ${window.from}…${window.to}`);
      for (const leg of batch?.legs ?? []) this.consider(next, path, leg, lastStop);
    }
    this.log.push(`zastávka ${stage + 1} — možnosti: ${next.length}`);
    return next;
  }

  private onwardWindow(path: Path): DateWindow | undefined {
    const { request } = this;
    const last = path.legs[path.legs.length - 1];
    const checkIn = checkInDate(last);
    const start = path.legs[0].date;
    const staysFromNext = request.destinations - path.legs.length;
    const reserveNights = staysFromNext * request.minNightsPerStop;
    const from = addDays(checkIn, request.minNightsPerStop);
    let to = minDate(addDays(checkIn, maxStayNights(request)), addDays(start, request.nights.max - reserveNights));
    if (request.latestReturn) to = minDate(to, addDays(request.latestReturn, -reserveNights));
    return from <= to ? { from, to } : undefined;
  }

  /** Balanced stays: about the same number of nights at every stop. */
  private preferredDate(path: Path, window: DateWindow): string {
    const { request } = this;
    const target = Math.round((request.nights.min + request.nights.max) / 2 / request.destinations);
    const date = addDays(checkInDate(path.legs[path.legs.length - 1]), Math.max(request.minNightsPerStop, target));
    return date < window.from ? window.from : date > window.to ? window.to : date;
  }

  // ── Flight home ────────────────────────────────────────────────────────────

  private async flightsHome(paths: Path[]): Promise<EurotripLeg[][]> {
    const { request } = this;
    const complete = paths.filter((p) => p.legs.length === request.destinations && (!request.requiredDestination || p.legs.some((l) => this.isRequired(l.to))));
    // One lookup per final city serves every path ending there.
    const groups = new Map<string, Path[]>();
    for (const path of this.rank(complete)) {
      const key = path.legs[path.legs.length - 1].to;
      groups.set(key, [...(groups.get(key) ?? []), path]);
    }

    const offers = new Map<string, EurotripLeg[]>();
    const lookups: Array<{ from: string; to: string; window: DateWindow; primary: boolean }> = [];
    for (const [city, group] of [...groups.entries()].slice(0, this.settings.beamWidth + 1)) {
      const windows = group.map((p) => returnWindow(p.legs, request)).filter((w): w is DateWindow => Boolean(w));
      if (windows.length === 0) continue;
      const window = { from: windows.map((w) => w.from).sort()[0], to: windows.map((w) => w.to).sort().reverse()[0] };
      const homes = [...new Set(group.flatMap((p) => permittedReturnAirports(p.origin, request)))];
      homes.forEach((home, i) => lookups.push({ from: city, to: home, window, primary: i === 0 }));
    }
    // Primary home airports first; alternative airports only with credits to spare.
    lookups.sort((a, b) => Number(b.primary) - Number(a.primary));

    for (const [index, lookup] of lookups.entries()) {
      if (this.credits.remaining < 1) {
        if (index === 0) throw new StopSearch({ code: "credit_cap", message: "Na zpáteční let už nezbyly kredity." });
        this.log.push(`návrat ${lookup.from} → ${lookup.to}: vynecháno kvůli limitu kreditů`);
        continue;
      }
      const batch = await this.call(() => this.provider.routeFares(lookup), `návrat ${lookup.from} → ${lookup.to} ${lookup.window.from}…${lookup.window.to}`);
      if (batch) offers.set(lookup.from, [...(offers.get(lookup.from) ?? []), ...batch.legs]);
    }

    const journeys: EurotripLeg[][] = [];
    for (const path of complete) {
      const home = pickReturnLeg(path.origin, path.legs, offers.get(path.legs[path.legs.length - 1].to) ?? [], request);
      if (!home) continue;
      const legs = [...path.legs, home];
      if (validateJourney(legs, this.ctx).length === 0) journeys.push(legs);
    }
    this.log.push(`kompletní trasy: ${journeys.length}`);
    return journeys;
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Credits kept back for the stages after `stage` (1 per later expansion + up to 2 for the flights home). */
  private reserveAfter(stage: number): number {
    const laterExpansions = Math.max(0, this.request.destinations - 1 - stage);
    return laterExpansions + Math.min(2, this.settings.beamWidth);
  }

  /** The least that must stay: 1 per later expansion + 1 flight home. */
  private minimalReserveAfter(stage: number): number {
    return Math.max(0, this.request.destinations - 1 - stage) + 1;
  }

  private consider(into: Path[], path: Path, leg: EurotripLeg, lastStop: boolean) {
    if (leg.toCoords && !this.coordinates[leg.to]) this.coordinates[leg.to] = leg.toCoords;
    if (rejectStopLeg(path.origin, path.legs, leg, this.ctx)) return;
    const legs = [...path.legs, leg];
    const { request } = this;
    // The required destination must be on the route by the last stop.
    if (lastStop && request.requiredDestination && !legs.some((l) => this.isRequired(l.to))) return;
    if (request.maxFlightBudgetPerPerson !== undefined) {
      const legsLeft = request.destinations + 1 - legs.length;
      if (legs.reduce((s, l) => s + l.priceCzk, 0) + legsLeft * LEG_PRICE_FLOOR_CZK > request.maxFlightBudgetPerPerson) return;
    }
    into.push({ origin: path.origin, legs });
  }

  private isRequired(code: string): boolean {
    const required = this.request.requiredDestination;
    return Boolean(required) && (code === required || placeKey(code) === placeKey(required!));
  }

  private partialScores(paths: Path[]): Map<Path, number> {
    const sums = paths.map((p) => p.legs.reduce((s, l) => s + l.priceCzk, 0));
    const [lo, hi] = [Math.min(...sums), Math.max(...sums)];
    const scores = new Map<Path, number>();
    paths.forEach((path, i) => {
      const price = hi === lo ? 1 : 1 - (sums[i] - lo) / (hi - lo);
      const appeal = path.legs.reduce((s, l) => s + (getDestinationProfile(l.to, { city: l.toCity }).appeal - 1) / 2, 0) / path.legs.length;
      const direct = path.legs.filter((l) => l.stops === 0).length / path.legs.length;
      const required = path.legs.some((l) => this.isRequired(l.to)) ? 1 : 0;
      scores.set(path, 0.45 * price + 0.35 * appeal + (this.request.preferDirect ? 0.2 : 0.1) * direct + required);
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
    this.log.push(`beam: ${beam.map((p) => p.legs.map((l) => l.to).join(">")).join(", ")}`);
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
