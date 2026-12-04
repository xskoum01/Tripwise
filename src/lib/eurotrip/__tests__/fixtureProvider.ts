import { CreditBudget } from "@/lib/serpapi/budget";
import type { CalendarResponse } from "@/lib/serpapi/calendar";
import { SerpApiError, type SerpApiErrorCode } from "@/lib/serpapi/errors";
import { calendarOneWayToLegs, exploreOneWayToLegs, type OneWayExploreResponse } from "@/lib/serpapi/oneWayNormalize";
import { inWindow } from "../dates";
import type { EdgeBatch, EdgeProvider, EdgeQuery, RouteQuery } from "../routePlanner";
import type { EurotripLeg } from "../types";
import calendarMxpPrg from "./fixtures/calendar-oneway-mxp-prg.json";
import exploreBcn from "./fixtures/explore-oneway-bcn-europe.json";
import explorePrg from "./fixtures/explore-oneway-prg-synthetic.json";

/**
 * Deterministic EdgeProvider for tests and the QA seed script: serves
 * recorded (p4/p5) and synthetic one-way offers through the real SerpApi
 * normalisers, charges 1 credit per uncached call against a CreditBudget
 * exactly like the live client does, and can simulate provider errors.
 * Never touches the network.
 */

export const TEST_NOW = new Date("2026-12-04T10:00:00Z");
export const TEST_MIN_DATE = "2026-12-06";

const ctx = (from: string) => ({ from, adults: 1, currency: "CZK", now: TEST_NOW, minDate: TEST_MIN_DATE, maxLegMinutes: 600 });

/** Recorded / synthetic responses normalised to legs. */
export function recordedExplore(from: "BCN" | "PRG"): EurotripLeg[] {
  const body = (from === "BCN" ? exploreBcn.data : explorePrg.data) as OneWayExploreResponse;
  return exploreOneWayToLegs(body, ctx(from));
}

export function recordedCalendarMxpPrg(): EurotripLeg[] {
  return calendarOneWayToLegs(calendarMxpPrg.data as CalendarResponse, { ...ctx("MXP"), to: "PRG" });
}

type Call = { kind: "explore" | "route"; from: string; to?: string; window: { from: string; to: string }; preferredDate?: string };

export type FixtureData = {
  /** Offers from an airport to anywhere. */
  explore: Record<string, EurotripLeg[]>;
  /** Offers for one route, key "FROM-TO". */
  routes: Record<string, EurotripLeg[]>;
};

export class FixtureEdgeProvider implements EdgeProvider {
  readonly calls: Call[] = [];
  private readonly seen = new Set<string>();

  constructor(
    private readonly data: FixtureData,
    readonly budget: CreditBudget = new CreditBudget(10),
    private readonly failures: Array<{ match: (call: Call) => boolean; code: SerpApiErrorCode }> = [],
  ) {}

  private exploreKey(query: EdgeQuery): string {
    return `explore:${query.from}:${query.preferredDate ?? query.window.from}`;
  }

  /** Simulates a response cache warmed by an earlier search: these overviews are free. */
  warmExplore(from: string, windowFrom: string): this {
    this.seen.add(`explore:${from}:${windowFrom}`);
    return this;
  }

  async isExploreCached(query: EdgeQuery): Promise<boolean> {
    return this.seen.has(this.exploreKey(query));
  }

  async explore(query: EdgeQuery): Promise<EdgeBatch> {
    const call: Call = { kind: "explore", from: query.from, window: query.window, preferredDate: query.preferredDate };
    return this.serve(call, this.exploreKey(query), this.data.explore[query.from] ?? []);
  }

  async routeFares(query: RouteQuery): Promise<EdgeBatch> {
    const call: Call = { kind: "route", from: query.from, to: query.to, window: query.window };
    return this.serve(call, `route:${query.from}-${query.to}:${query.window.from}:${query.window.to}`, this.data.routes[`${query.from}-${query.to}`] ?? []);
  }

  private async serve(call: Call, key: string, legs: EurotripLeg[]): Promise<EdgeBatch> {
    this.calls.push(call);
    const failure = this.failures.find((f) => f.match(call));
    if (failure) throw new SerpApiError(failure.code);
    const cached = this.seen.has(key);
    if (!cached) {
      // Same rule as SerpApiClient.execute: refuse before the request when the cap is reached.
      if (!this.budget.canSpend()) throw new SerpApiError("budget_blocked", `limit ${this.budget.maxCredits} kreditů na jednu akci`);
      this.budget.spend(1);
      this.seen.add(key);
    }
    return { legs: legs.filter((leg) => inWindow(leg.date, call.window)), charged: cached ? 0 : 1, fromCache: cached };
  }
}

/** Small synthetic leg factory. */
export function leg(from: string, to: string, date: string, priceCzk: number, extra: Partial<EurotripLeg> = {}): EurotripLeg {
  return {
    from,
    to,
    date,
    priceCzk,
    originalPrice: { amount: priceCzk, currency: "CZK" },
    stops: 0,
    durationMin: 120,
    airline: "Ryanair",
    source: "fixture",
    observedAt: "2026-12-04T03:30:00.000Z",
    completeness: "price-only",
    ...extra,
  };
}

/** The fixture world used by the QA seed and the main scenario tests. */
export function recordedWorld(): FixtureData {
  return {
    explore: {
      PRG: recordedExplore("PRG"),
      BCN: recordedExplore("BCN"),
      FCO: [leg("FCO", "BCN", "2027-03-09", 880, { airline: "Vueling" }), leg("FCO", "ATH", "2027-03-09", 1290, { airline: "Aegean" }), leg("FCO", "NCE", "2027-03-08", 750)],
    },
    routes: {
      "MXP-PRG": recordedCalendarMxpPrg(),
      "NCE-PRG": [leg("NCE", "PRG", "2027-03-14", 1990, { source: "fixture", airline: undefined, stops: undefined, durationMin: undefined })],
      "ATH-PRG": [leg("ATH", "PRG", "2027-03-15", 1450, { airline: undefined, stops: undefined, durationMin: undefined })],
    },
  };
}
