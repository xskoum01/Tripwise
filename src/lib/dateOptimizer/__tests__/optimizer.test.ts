import { describe, expect, it } from "vitest";
import { SerpApiFlightsAdapter } from "@/lib/search/adapters/serpapiFlightsAdapter";
import { spansWeekend } from "@/lib/search/durationPolicy";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import type { DateOptimizerDiagnostics, ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import { CreditBudget } from "@/lib/serpapi/budget";
import { calendarToItineraries, type CalendarQuery } from "@/lib/serpapi/calendar";
import { SerpApiError } from "@/lib/serpapi/errors";
import { makeClient, mockFetch } from "@/lib/serpapi/__tests__/helpers";
import bcn from "@/lib/search/__tests__/fixtures/recorded/calendar-PRG-BCN-2.json";
import dbv from "@/lib/search/__tests__/fixtures/recorded/calendar-VIE-DBV-7.json";
import nap from "@/lib/search/__tests__/fixtures/recorded/calendar-VIE-NAP-6.json";
import krk from "@/lib/search/__tests__/fixtures/recorded/calendar-VIE-KRK-5.json";
import { getDateOptimizerConfig, type DateOptimizerConfig } from "../config";
import { runDateOptimizer, type CalendarSource } from "../optimizer";
import { planDateOptimization, policyOf, type OptimizerJob } from "../plan";
import { calendarRouteDateFinder } from "../routeDates";
import { serpApiCalendarSource } from "../serpapiCalendarSource";

const NOW = new Date("2026-12-04T09:00:00Z");
const ON: DateOptimizerConfig = { ...getDateOptimizerConfig({} as NodeJS.ProcessEnv), enabled: true };

function diag(): DateOptimizerDiagnostics {
  return { enabled: true, trigger: "ran", routes: [], creditsUsed: 0, cacheHits: 0, notes: [] };
}

function trip(partial: Partial<ItineraryOption> & Pick<ItineraryOption, "destinationAirportCode" | "nights">): ItineraryOption {
  const depart = partial.dates?.depart ?? "2027-01-15";
  const ret = partial.dates?.return ?? new Date(new Date(`${depart}T00:00:00Z`).getTime() + partial.nights * 86400000).toISOString().slice(0, 10);
  return {
    id: `t-${partial.origin ?? "VIE"}-${partial.destinationAirportCode}-${depart}-${partial.nights}`,
    provider: "serpapi-explore",
    source: "Google Flights",
    availabilityStatus: "indicative",
    origin: "VIE",
    destination: partial.destinationAirportCode,
    destinationType: "any",
    destinationMode: "any",
    month: 1,
    totalPrice: 1000,
    priceCzk: 1000,
    currency: "CZK",
    airline: "X",
    sourceUrl: "https://www.google.com/travel/flights",
    departureTime: "",
    returnTime: "",
    direct: true,
    weekendFit: 60,
    destinationValue: 70,
    reliability: 70,
    segments: [],
    outboundSegments: [],
    inboundSegments: [],
    ...partial,
    dates: { depart, return: ret },
  } as ItineraryOption;
}

/** Fake Calendar source: records calls; responses per route. */
function fakeSource(responses: Record<string, ItineraryOption[] | Error>, options: { cached?: Record<string, ItineraryOption[]>; remaining?: number } = {}) {
  const fetched: CalendarQuery[] = [];
  const source: CalendarSource = {
    peek: async (q) => options.cached?.[`${q.origin}-${q.destination}`],
    fetch: async (q, { budget }) => {
      fetched.push(q);
      const r = responses[`${q.origin}-${q.destination}`];
      if (r instanceof Error) throw r;
      budget?.spend(1);
      return { itineraries: r ?? [], charged: 1, fromCache: false };
    },
    remainingCredits: async () => options.remaining ?? 200,
  };
  return { source, fetched };
}

const flexible = (wish: string, extra: Partial<TravelSearchRequest> = {}) => ({ ...parseTravelWish(wish, { origins: ["VIE"] }), ...extra });
const anyMatch = () => true;

describe("date optimiser — configuration", () => {
  it("is enabled by default for interactive search, off in discovery, and limits are configurable", () => {
    expect(getDateOptimizerConfig({} as NodeJS.ProcessEnv)).toMatchObject({ enabled: true, inDiscovery: false, maxCalendarRequests: 2, minRemainingCredits: 60 });
    expect(getDateOptimizerConfig({ DATE_OPTIMIZER_ENABLED: "false" } as unknown as NodeJS.ProcessEnv).enabled).toBe(false);
    const c = getDateOptimizerConfig({ DATE_OPTIMIZER_ENABLED: "true", DATE_OPTIMIZER_MAX_ROUTES: "9", DATE_OPTIMIZER_MAX_CALENDAR_REQUESTS: "1", DATE_OPTIMIZER_MIN_REMAINING_CREDITS: "80" } as unknown as NodeJS.ProcessEnv);
    expect(c).toMatchObject({ enabled: true, maxRoutes: 5, maxCalendarRequests: 1, minRemainingCredits: 80 });
  });
});

describe("date optimiser — deterministic triggers", () => {
  const request = flexible("Z Vídně kamkoliv na 5 nocí v lednu");
  const shortKrk = trip({ destinationAirportCode: "KRK", nights: 3, priceCzk: 900 });
  const shortBgy = trip({ destinationAirportCode: "BGY", nights: 2, priceCzk: 950 });

  it("does nothing while disabled (no calls, no jobs)", () => {
    const plan = planDateOptimization({ request, candidates: [shortKrk], catalogue: [], matchesNonDuration: anyMatch, config: { ...ON, enabled: false }, now: NOW });
    expect(plan).toMatchObject({ trigger: "disabled", jobs: [] });
  });

  it("plans the cheapest promising routes whose dates do not fit, within maxRoutes", () => {
    const plan = planDateOptimization({ request, candidates: [shortBgy, shortKrk, trip({ destinationAirportCode: "LIS", nights: 2, priceCzk: 3000 })], catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW });
    expect(plan.trigger).toBe("ran");
    expect(plan.jobs.map((j) => j.destination)).toEqual(["KRK", "BGY"]);
    expect(plan.jobs[0]).toMatchObject({ origin: "VIE", nights: 5, from: "2027-01-05", to: "2027-01-31" });
  });

  it("is not needed when enough well-suited results exist", () => {
    const suited = ["A", "B", "C", "D"].map((code) => trip({ destinationAirportCode: code, nights: 5 }));
    expect(planDateOptimization({ request, candidates: suited, catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW }).trigger).toBe("not-needed");
  });

  it("respects non-duration constraints and the catalogue before any call", () => {
    const offTopic = planDateOptimization({ request, candidates: [shortKrk], catalogue: [], matchesNonDuration: () => false, config: ON, now: NOW });
    expect(offTopic.trigger).toBe("no-candidates");
    const known = planDateOptimization({ request, candidates: [shortKrk], catalogue: [{ origin: "VIE", destinationCode: "KRK", departDate: "2027-01-20", nights: 5 }], matchesNonDuration: anyMatch, config: ON, now: NOW });
    expect(known.jobs).toHaveLength(0);
    expect(known.notes[0]).toContain("katalogu");
  });

  it("skips exact dates, specific destinations (handled by the date finder) and discovery", () => {
    expect(planDateOptimization({ request: { ...request, dateFrom: "2027-01-10", dateTo: "2027-01-15", datePrecision: undefined }, candidates: [shortKrk], catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW }).trigger).toBe("not-needed");
    expect(planDateOptimization({ request: { ...request, destinationCodes: ["KRK"] }, candidates: [shortKrk], catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW }).trigger).toBe("not-needed");
    expect(planDateOptimization({ request: { ...request, purpose: "discovery" }, candidates: [shortKrk], catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW }).trigger).toBe("disabled");
  });
});

describe("date optimiser — execution", () => {
  const request = flexible("Z Vídně kamkoliv na 5 nocí v lednu");
  const policy = policyOf(request);
  const job: OptimizerJob = { origin: "VIE", destination: "KRK", nights: 5, from: "2027-01-05", to: "2027-01-31", reason: "test" };
  const krkOffers = calendarToItineraries(krk, { origin: "VIE", destination: "KRK", currency: "CZK" });

  it("adds the cheapest suitable dates (additive, price-only, reason attached)", async () => {
    const { source } = fakeSource({ "VIE-KRK": krkOffers });
    const d = diag();
    const run = await runDateOptimizer([job], { request, policy, existing: [], config: ON, source, budget: new CreditBudget(3) }, d);
    expect(run.results).toHaveLength(ON.offersPerRoute);
    expect(run.results.every((t) => t.nights === 5 && t.completeness === "price-only" && t.optimizedReason === "test")).toBe(true);
    expect(run.results[0].totalPrice).toBe(2093);
    expect(d.creditsUsed).toBe(1);
  });

  it("uses the cache first without spending budget", async () => {
    const { source, fetched } = fakeSource({}, { cached: { "VIE-KRK": krkOffers } });
    const budget = new CreditBudget(1);
    const d = diag();
    const run = await runDateOptimizer([job], { request, policy, existing: [], config: ON, source, budget }, d);
    expect(fetched).toHaveLength(0);
    expect(budget.used).toBe(0);
    expect(run.results.length).toBeGreaterThan(0);
    expect(d.routes[0].outcome).toBe("cache");
  });

  it("no Calendar results → no extra offers, no error", async () => {
    const { source } = fakeSource({ "VIE-KRK": [] });
    const d = diag();
    const run = await runDateOptimizer([job], { request, policy, existing: [], config: ON, source }, d);
    expect(run.results).toHaveLength(0);
    expect(d.routes[0].outcome).toBe("empty");
  });

  it("Calendar timeout degrades gracefully and the next route still runs", async () => {
    const { source, fetched } = fakeSource({ "VIE-KRK": new SerpApiError("timeout"), "VIE-BGY": krkOffers.map((t) => ({ ...t, destinationAirportCode: "BGY" })) });
    const d = diag();
    const run = await runDateOptimizer([job, { ...job, destination: "BGY" }], { request, policy, existing: [], config: ON, source }, d);
    expect(fetched).toHaveLength(2);
    expect(d.routes.map((r) => r.outcome)).toEqual(["error", "ok"]);
    expect(run.results.length).toBeGreaterThan(0);
  });

  it("exhausted credits: per-action cap and the global minimum both stop paid calls", async () => {
    const spent = new CreditBudget(1);
    spent.spend(1);
    const a = fakeSource({ "VIE-KRK": krkOffers });
    const d1 = diag();
    expect((await runDateOptimizer([job], { request, policy, existing: [], config: ON, source: a.source, budget: spent }, d1)).results).toHaveLength(0);
    expect(a.fetched).toHaveLength(0);
    expect(d1.routes[0].outcome).toBe("skipped");

    const b = fakeSource({ "VIE-KRK": krkOffers }, { remaining: ON.minRemainingCredits });
    const d2 = diag();
    expect((await runDateOptimizer([job], { request, policy, existing: [], config: ON, source: b.source }, d2)).results).toHaveLength(0);
    expect(b.fetched).toHaveLength(0);
  });

  it("drops duplicates of already known dates and honours maxCalendarRequests", async () => {
    const { source, fetched } = fakeSource({ "VIE-KRK": krkOffers, "VIE-BGY": [] });
    const known = krkOffers[0];
    const run = await runDateOptimizer([job, { ...job, destination: "BGY" }], { request, policy, existing: [known], config: { ...ON, maxCalendarRequests: 1 }, source }, diag());
    expect(run.results.some((t) => t.dates.depart === known.dates.depart && t.dates.return === known.dates.return)).toBe(false);
    expect(fetched).toHaveLength(1);
  });

  it("keeps only dates inside the request: budget and weekend wish", async () => {
    const weekend = flexible("Na víkend kamkoliv do 1700 Kč");
    const offers = calendarToItineraries(bcn, { origin: "PRG", destination: "BCN", currency: "CZK" });
    const { source } = fakeSource({ "PRG-BCN": offers });
    const run = await runDateOptimizer([{ origin: "PRG", destination: "BCN", nights: 2, from: "2027-02-01", to: "2027-02-28", reason: "t" }], { request: weekend, policy: policyOf(weekend), existing: [], config: ON, source }, diag());
    expect(run.results.length).toBeGreaterThan(0);
    expect(run.results.every((t) => (t.totalPrice ?? 0) <= 1700)).toBe(true);
    expect(run.results.every((t) => spansWeekend(t.dates.depart, t.dates.return))).toBe(true);
    expect(offers.some((t) => !spansWeekend(t.dates.depart, t.dates.return))).toBe(true);
  });
});

describe("specific destination with flexible dates — Calendar date finder", () => {
  it("VIE→DBV in June 2027 (beyond Explore's 6 months): calendar dates + Google Flights for the cheapest", async () => {
    const { impl, calls } = mockFetch([{ body: dbv }, { body: {} }]);
    const { client, config } = makeClient(impl);
    const finder = calendarRouteDateFinder({ config: ON, source: serpApiCalendarSource(client, config, { category: "interactive", manual: true }), diagnostics: diag(), now: () => NOW });
    const request = { ...parseTravelWish("Z Vídně do Dubrovniku v červnu na týden", { origins: ["VIE"] }), creditBudget: new CreditBudget(3) };
    const result = await new SerpApiFlightsAdapter(client, config, () => NOW, finder).searchTrips(request);
    expect(calls[0].url).toContain("engine=google_flights_calendar");
    expect(calls[0].url).toContain("round_trip_days=7");
    expect(calls[1].url).toContain("outbound_date=2027-06-08");
    expect(result.status).toBe("success");
    expect(result.results.length).toBe(ON.offersPerRoute + 1);
    expect(result.results.every((t) => t.nights === 7)).toBe(true);
    expect(request.creditBudget.used).toBe(2);
  });

  it("without the finder (flag off) the adapter behaves exactly as before", async () => {
    const { impl, calls } = mockFetch([]);
    const { client, config } = makeClient(impl);
    const request = { ...parseTravelWish("Z Vídně do Dubrovniku v červnu na týden", { origins: ["VIE"] }), creditBudget: new CreditBudget(3) };
    const result = await new SerpApiFlightsAdapter(client, config, () => NOW).searchTrips(request);
    expect(result.status).toBe("skipped");
    expect(calls).toHaveLength(0);
  });

  it("Calendar failure falls back to the Explore date lookup", async () => {
    const { impl, calls } = mockFetch([{ status: 500, body: { error: "boom" } }, { body: {} }]);
    const { client, config } = makeClient(impl);
    const finder = calendarRouteDateFinder({ config: ON, source: serpApiCalendarSource(client, config, { category: "interactive", manual: true }), diagnostics: diag(), now: () => NOW });
    const request = { ...parseTravelWish("Do Říma v lednu na 3 noci", { origins: ["PRG"] }), creditBudget: new CreditBudget(3) };
    const result = await new SerpApiFlightsAdapter(client, config, () => NOW, finder).searchTrips(request);
    expect(calls.map((c) => new URL(c.url).searchParams.get("engine"))).toEqual(["google_flights_calendar", "google_travel_explore"]);
    expect(result.status).toBe("success");
  });
});

describe("date optimiser — recorded VIE→NAP benchmark (impractically short stay)", () => {
  // Live 2026-12-04: the catalogue only knew a 2-night Naples trip (1 164 Kč);
  // one Calendar request found a 6-night stay for less (7.–13. 2. 2027, 1 022 Kč).
  const request = flexible("Z Vídně kamkoliv na 6 nocí v únoru");
  const policy = policyOf(request);
  const offers = calendarToItineraries(nap, { origin: "VIE", destination: "NAP", currency: "CZK" });
  const shortNap = trip({ destinationAirportCode: "NAP", nights: 2, priceCzk: 1164, totalPrice: 1164, dates: { depart: "2027-02-12", return: "2027-02-14" } });

  it("normalises every recorded date as a 6-night price-only offer", () => {
    expect(offers).toHaveLength(28);
    expect(offers.every((t) => t.nights === 6 && t.completeness === "price-only")).toBe(true);
  });

  it("plans NAP for the 2-night candidate and finds a longer, cheaper stay for one credit", async () => {
    const plan = planDateOptimization({ request, candidates: [shortNap], catalogue: [], matchesNonDuration: anyMatch, config: ON, now: NOW });
    expect(plan.trigger).toBe("ran");
    expect(plan.jobs).toHaveLength(1);
    expect(plan.jobs[0]).toMatchObject({ origin: "VIE", destination: "NAP", nights: 6 });
    const { source, fetched } = fakeSource({ "VIE-NAP": offers });
    const budget = new CreditBudget(3);
    const d = diag();
    const run = await runDateOptimizer(plan.jobs, { request, policy, existing: [shortNap], config: ON, source, budget }, d);
    expect(fetched).toHaveLength(1);
    expect(budget.used).toBe(1);
    expect(run.results[0]).toMatchObject({ nights: 6, totalPrice: 1022, dates: { depart: "2027-02-07", return: "2027-02-13" } });
    expect(run.results[0].totalPrice).toBeLessThan(1164);
  });
});
