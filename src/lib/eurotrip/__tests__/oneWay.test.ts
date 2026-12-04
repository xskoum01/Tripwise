import { describe, expect, it } from "vitest";
import { CreditBudget } from "@/lib/serpapi/budget";
import type { FlightsResponse } from "@/lib/serpapi/normalize";
import { exploreOneWayToLegs, flightsOneWayToLegs, type OneWayExploreResponse } from "@/lib/serpapi/oneWayNormalize";
import { calendarOneWay, calendarOneWayParams, exploreOneWay, exploreOneWayParams, flightsOneWayParams } from "@/lib/serpapi/oneWayService";
import { makeClient, mockFetch, TEST_KEY } from "@/lib/serpapi/__tests__/helpers";
import { recordedCalendarMxpPrg, recordedExplore, TEST_MIN_DATE, TEST_NOW } from "./fixtureProvider";
import calendar from "./fixtures/calendar-oneway-mxp-prg.json";
import exploreBcn from "./fixtures/explore-oneway-bcn-europe.json";
import flights from "./fixtures/flights-oneway-mxp-prg-synthetic.json";

describe("one-way normalisation (recorded p4 / p5)", () => {
  it("maps Explore one-way destinations to dated price-only legs", () => {
    const legs = recordedExplore("BCN");
    const mxp = legs.find((l) => l.to === "MXP")!;
    expect(mxp).toMatchObject({ from: "BCN", date: "2027-03-10", priceCzk: 390, stops: 0, durationMin: 100, airline: "Vueling", completeness: "price-only", source: "google-explore" });
    expect(mxp.arrivalDate).toBeUndefined(); // never invented for price-only legs
    expect(mxp.segments).toBeUndefined();
    expect(legs.find((l) => l.to === "PRG")).toMatchObject({ date: "2027-03-02", priceCzk: 779 });
    // Unpriced destinations, implausible prices and impractically long journeys are dropped.
    expect(legs.every((l) => l.priceCzk >= 150 && l.priceCzk <= 15000)).toBe(true);
    expect(legs.find((l) => l.to === "JTR")).toBeUndefined(); // 1 160 min
    expect(legs.find((l) => l.to === "PFO")).toBeUndefined(); // 14 998 Kč, 1 590 min
    expect(legs.length).toBeGreaterThan(30);
    expect(legs.find((l) => l.to === "LTN")?.toCoords).toEqual({ lat: 51.5072178, lng: -0.1275862 });
  });

  it("drops departures sooner than the minimum lead time", () => {
    const legs = exploreOneWayToLegs(exploreBcn.data as OneWayExploreResponse, { from: "BCN", adults: 1, currency: "CZK", now: TEST_NOW, minDate: "2027-03-05", maxLegMinutes: 600 });
    expect(legs.every((l) => l.date >= "2027-03-05")).toBe(true);
  });

  it("divides provider totals by the number of adults (per-person semantics)", () => {
    const legs = exploreOneWayToLegs(exploreBcn.data as OneWayExploreResponse, { from: "BCN", adults: 2, currency: "CZK", now: TEST_NOW, minDate: TEST_MIN_DATE, maxLegMinutes: 600 });
    const mxp = legs.find((l) => l.to === "MXP")!;
    expect(mxp.priceCzk).toBe(195);
    expect(mxp.originalPrice).toEqual({ amount: 390, currency: "CZK", passengers: 2 });
  });

  it("maps the one-way Calendar to one price per day", () => {
    const legs = recordedCalendarMxpPrg();
    expect(legs).toHaveLength(11);
    expect(legs[0]).toMatchObject({ from: "MXP", to: "PRG", date: "2027-03-12", priceCzk: 755, source: "google-calendar" });
    expect(Math.min(...legs.map((l) => l.priceCzk))).toBe(609);
  });

  it("maps Google Flights one-way options to complete legs of exactly that route and day", () => {
    const legs = flightsOneWayToLegs(flights.data as FlightsResponse, { from: "MXP", to: "PRG", date: "2027-03-15", adults: 1, currency: "CZK", now: TEST_NOW });
    expect(legs.map((l) => l.priceCzk)).toEqual([689, 1490, 3120]); // the 16 March option is not this leg
    expect(legs[0]).toMatchObject({ completeness: "complete", stops: 0, arrivalDate: "2027-03-15", airline: "easyJet" });
    expect(legs[0].segments?.[0].flightNumber).toBe("U2 3851");
    expect(legs[2].stops).toBe(1);
  });
});

describe("one-way SerpApi parameters", () => {
  it("Explore asks for an exact day or a month, one-way, Europe", () => {
    expect(exploreOneWayParams("BCN", { month: "2027-03" })).toMatchObject({ engine: "google_travel_explore", departure_id: "BCN", arrival_area_id: "/m/02j9z", type: "2", month: "3" });
    const exact = exploreOneWayParams("BCN", { date: "2027-03-10" });
    expect(exact.outbound_date).toBe("2027-03-10");
    expect(exact.month).toBeUndefined();
  });

  it("Calendar is one-way and capped at 31 days", () => {
    const params = calendarOneWayParams("MXP", "PRG", { from: "2027-03-01", to: "2027-05-01" });
    expect(params).toMatchObject({ engine: "google_flights_calendar", type: "2", date_range_start: "2027-03-01", date_range_end: "2027-03-31" });
    expect(flightsOneWayParams("MXP", "PRG", "2027-03-15")).toMatchObject({ engine: "google_flights", type: "2", outbound_date: "2027-03-15" });
  });
});

describe("one-way service through the shared client (mocked fetch)", () => {
  it("charges the per-search budget once and serves the repeat from cache", async () => {
    const { impl, calls } = mockFetch([{ body: exploreBcn.data }]);
    const { client, config } = makeClient(impl);
    const budget = new CreditBudget(6);
    const q = { from: "BCN", when: { month: "2027-03" }, now: TEST_NOW, minDate: TEST_MIN_DATE, maxLegMinutes: 600 };
    const first = await exploreOneWay(client, config, q, { category: "interactive", manual: true, budget });
    const second = await exploreOneWay(client, config, q, { category: "interactive", manual: true, budget });
    expect(first.charged).toBe(1);
    expect(second).toMatchObject({ charged: 0, fromCache: true });
    expect(budget.used).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("type=2");
    expect(JSON.stringify(first.legs)).not.toContain(TEST_KEY);
  });

  it("refuses a paid call when the per-search cap is used up", async () => {
    const { impl, calls } = mockFetch([{ body: calendar.data }]);
    const { client, config } = makeClient(impl);
    const budget = new CreditBudget(1);
    budget.spend(1);
    await expect(calendarOneWay(client, config, { from: "MXP", to: "PRG", window: { from: "2027-03-12", to: "2027-03-22" }, now: TEST_NOW, minDate: TEST_MIN_DATE }, { category: "interactive", budget })).rejects.toMatchObject({ code: "budget_blocked" });
    expect(calls).toHaveLength(0);
  });
});

describe("Explore one-way asks for a month, never an exact day (live finding 2026-12-04)", () => {
  it("onward legs use the month of the preferred date; the first leg the month of the window", async () => {
    const { exploreWhenFor } = await import("../serpApiEdgeProvider");
    expect(exploreWhenFor({ preferredDate: "2027-03-05", window: { from: "2027-03-03", to: "2027-03-09" } })).toEqual({ month: "2027-03" });
    expect(exploreWhenFor({ window: { from: "2027-04-28", to: "2027-05-04" } })).toEqual({ month: "2027-04" });
    expect(exploreOneWayParams("BGY", exploreWhenFor({ preferredDate: "2027-03-05", window: { from: "2027-03-03", to: "2027-03-09" } }))).toMatchObject({ month: "3", type: "2" });
    expect(exploreOneWayParams("BGY", exploreWhenFor({ preferredDate: "2027-03-05", window: { from: "2027-03-03", to: "2027-03-09" } })).outbound_date).toBeUndefined();
  });

  it("the recorded BGY month response yields onward legs inside a one-week window", async () => {
    const bgy = (await import("./fixtures/explore-oneway-bgy-month3.json")).default;
    const legs = exploreOneWayToLegs(bgy.data as OneWayExploreResponse, { from: "BGY", adults: 1, currency: "CZK", now: TEST_NOW, minDate: TEST_MIN_DATE, maxLegMinutes: 600 });
    const inWindow = legs.filter((l) => l.date >= "2027-03-03" && l.date <= "2027-03-09");
    expect(legs.length).toBeGreaterThan(20);
    expect(inWindow.map((l) => l.to)).toEqual(expect.arrayContaining(["ATH", "VIE", "MLA"]));
    expect(inWindow.every((l) => l.priceCzk <= 15000)).toBe(true);
  });
});
