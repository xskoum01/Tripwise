import { describe, expect, it } from "vitest";
import { EUROTRIP_HARD_MAX_CREDITS, eurotripMaxDestinations, getEurotripConfig, isEurotripLiveSearchAvailable } from "../config";
import { defaultDestinations, EUROTRIP_DEFAULTS, EUROTRIP_LIMITS, supportedMaxDestinations } from "../defaults";
import { describeEurotripSearch, parseEurotripRequest, rollingWindow, selectableMonths } from "../request";
import { TEST_NOW } from "./fixtureProvider";

const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;

describe("configuration", () => {
  it("defaults to 6 credits per search and clamps to the hard maximum of 10", () => {
    expect(getEurotripConfig(env({})).maxCreditsPerSearch).toBe(6);
    expect(getEurotripConfig(env({ EUROTRIP_MAX_CREDITS_PER_SEARCH: "50" })).maxCreditsPerSearch).toBe(EUROTRIP_HARD_MAX_CREDITS);
    expect(EUROTRIP_HARD_MAX_CREDITS).toBe(10);
    expect(getEurotripConfig(env({ EUROTRIP_MAX_CREDITS_PER_SEARCH: "0" })).maxCreditsPerSearch).toBe(1);
    expect(getEurotripConfig(env({ EUROTRIP_MAX_CREDITS_PER_SEARCH: "abc" })).maxCreditsPerSearch).toBe(6);
  });

  it("is enabled by default; live search needs SerpApi configured and enabled", () => {
    expect(getEurotripConfig(env({})).enabled).toBe(true);
    expect(getEurotripConfig(env({ EUROTRIP_ENABLED: "false" })).enabled).toBe(false);
    expect(isEurotripLiveSearchAvailable(env({}))).toBe(false);
    expect(isEurotripLiveSearchAvailable(env({ SERPAPI_API_KEY: "x", SERPAPI_ENABLED: "false" }))).toBe(false);
    expect(isEurotripLiveSearchAvailable(env({ SERPAPI_API_KEY: "x" }))).toBe(true);
  });
});

describe("shared defaults", () => {
  it("one table drives the form, the validation and the planner", () => {
    expect(EUROTRIP_DEFAULTS).toMatchObject({ dateMode: "next3", nights: { min: 7, max: 14 }, destinations: { min: 2, max: 4 }, minNightsPerStop: 2, preferDirect: true, style: "any" });
    expect(EUROTRIP_LIMITS).toMatchObject({ nights: { min: 3, max: 30 }, destinations: { min: 2, max: 6 }, minNightsPerStop: { min: 1, max: 5 }, rollingMonths: 3 });
  });

  it("exposes only as many destinations as the credit cap supports", () => {
    expect(supportedMaxDestinations(6)).toBe(4); // default cap
    expect(supportedMaxDestinations(4)).toBe(2);
    expect(supportedMaxDestinations(1)).toBe(2);
    expect(supportedMaxDestinations(7)).toBe(5);
    expect(supportedMaxDestinations(EUROTRIP_HARD_MAX_CREDITS)).toBe(6);
    expect(eurotripMaxDestinations(env({}))).toBe(4);
    expect(defaultDestinations(2)).toEqual({ min: 2, max: 2 });
  });
});

describe("request parsing", () => {
  const base = { origins: ["PRG"] };

  it("empty form → the defaults: next 3 months, 7–14 nights, 2–4 destinations", () => {
    const parsed = parseEurotripRequest(base, TEST_NOW);
    expect(parsed).toEqual({
      ok: true,
      request: {
        origins: ["PRG"],
        // Today 2026-12-04: earliest departure in 2 days, the whole trip back by 2027-03-04.
        departureWindow: { from: "2026-12-06", to: "2027-02-25" },
        latestReturn: "2027-03-04",
        nights: { min: 7, max: 14 },
        destinations: { min: 2, max: 4 },
        maxFlightBudgetPerPerson: undefined,
        requiredDestination: undefined,
        minNightsPerStop: 2,
        preferDirect: true,
        style: "any",
      },
    });
  });

  it("the rolling window moves with today and is not hardcoded", () => {
    expect(rollingWindow(new Date("2027-01-31T08:00:00Z"))).toEqual({ from: "2027-02-02", to: "2027-04-30" });
    expect(rollingWindow(new Date("2027-05-15T08:00:00Z"))).toEqual({ from: "2027-05-17", to: "2027-08-15" });
  });

  it("offers the next six months, labelled with the year in the form", () => {
    expect(selectableMonths(TEST_NOW)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]);
  });

  it("month mode → departure in the month, the return inside the provider horizon", () => {
    const parsed = parseEurotripRequest({ ...base, dateMode: "month", month: "2027-03", nightsMin: 7, nightsMax: 10 }, TEST_NOW);
    expect(parsed).toMatchObject({ ok: true, request: { departureWindow: { from: "2027-03-01", to: "2027-03-31" }, latestReturn: "2027-04-10" } });
    // The last offered month: the return is capped at the horizon, departures leave room for the shortest trip.
    const last = parseEurotripRequest({ ...base, dateMode: "month", month: "2027-05", nightsMin: 7, nightsMax: 14 }, TEST_NOW);
    expect(last).toMatchObject({ ok: true, request: { latestReturn: "2027-06-02", departureWindow: { from: "2027-05-01", to: "2027-05-26" } } });
  });

  it("range mode → the whole trip fits inside the range, nothing is widened", () => {
    const parsed = parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2027-03-01", dateTo: "2027-03-20", nightsMin: 7, nightsMax: 10 }, TEST_NOW);
    expect(parsed).toMatchObject({ ok: true, request: { departureWindow: { from: "2027-03-01", to: "2027-03-13" }, latestReturn: "2027-03-20" } });
    expect(parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2026-12-05", dateTo: "2027-01-20" }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("Nejdřív") });
    expect(parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2027-05-01", dateTo: "2027-06-30" }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("půl roku") });
    expect(parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2027-03-01", dateTo: "2027-03-05" }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("kratší") });
  });

  it("migrates the legacy exact number of destinations to a range", () => {
    expect(parseEurotripRequest({ ...base, destinations: 3, nightsMin: 9, nightsMax: 12 }, TEST_NOW)).toMatchObject({ ok: true, request: { destinations: { min: 3, max: 3 } } });
    expect(parseEurotripRequest({ ...base, destinations: 2, returnTo: "same" } as never, TEST_NOW)).toMatchObject({ ok: true, request: { destinations: { min: 2, max: 2 } } });
  });

  it("validates ranges: min ≤ max, equal values allowed, limits and the supported maximum", () => {
    expect(parseEurotripRequest({ ...base, nightsMin: 10, nightsMax: 10 }, TEST_NOW)).toMatchObject({ ok: true, request: { nights: { min: 10, max: 10 } } });
    expect(parseEurotripRequest({ ...base, nightsMin: 12, nightsMax: 8 }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("Nejméně nocí") });
    expect(parseEurotripRequest({ ...base, nightsMin: 2 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, nightsMax: 31 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, nightsMin: 20, nightsMax: 30 }, TEST_NOW)).toMatchObject({ ok: true, request: { nights: { min: 20, max: 30 } } });
    expect(parseEurotripRequest({ ...base, destinationsMin: 3, destinationsMax: 3 }, TEST_NOW)).toMatchObject({ ok: true, request: { destinations: { min: 3, max: 3 } } });
    expect(parseEurotripRequest({ ...base, destinationsMin: 4, destinationsMax: 3 }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("destinací") });
    expect(parseEurotripRequest({ ...base, destinationsMax: 5 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, destinationsMax: 6, nightsMax: 20 }, TEST_NOW, { maxDestinations: 6 })).toMatchObject({ ok: true, request: { destinations: { min: 2, max: 6 } } });
    expect(parseEurotripRequest({ ...base, destinationsMin: 1 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, minNightsPerStop: 6 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, minNightsPerStop: 1 }, TEST_NOW)).toMatchObject({ ok: true, request: { minNightsPerStop: 1 } });
  });

  it("minimum nights per destination must fit the longest route — never violated, never silently changed", () => {
    expect(parseEurotripRequest({ ...base, destinationsMax: 4, minNightsPerStop: 5, nightsMax: 14 }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("20 nocí") });
    expect(parseEurotripRequest({ ...base, destinationsMin: 2, destinationsMax: 2, minNightsPerStop: 5, nightsMin: 7, nightsMax: 10 }, TEST_NOW)).toMatchObject({
      ok: true,
      request: { nights: { min: 7, max: 10 }, minNightsPerStop: 5 },
    });
  });

  it("drops unknown airports and requires at least one", () => {
    expect(parseEurotripRequest({ origins: ["prg", "XXX", "VIE", "VIE"] }, TEST_NOW)).toMatchObject({ ok: true, request: { origins: ["PRG", "VIE"] } });
    expect(parseEurotripRequest({ origins: [] }, TEST_NOW)).toMatchObject({ ok: false, error: "Vyber aspoň jedno letiště." });
    expect(parseEurotripRequest({ origins: ["XXX"] }, TEST_NOW)).toMatchObject({ ok: false });
  });

  it("budget: empty = no limit, otherwise a strict positive maximum (no hidden floor or ceiling)", () => {
    expect(parseEurotripRequest({ ...base, flightBudget: "" }, TEST_NOW)).toMatchObject({ ok: true, request: { maxFlightBudgetPerPerson: undefined } });
    expect(parseEurotripRequest({ ...base, flightBudget: 650 }, TEST_NOW)).toMatchObject({ ok: true, request: { maxFlightBudgetPerPerson: 650 } });
    expect(parseEurotripRequest({ ...base, flightBudget: "250000" }, TEST_NOW)).toMatchObject({ ok: true, request: { maxFlightBudgetPerPerson: 250000 } });
    expect(parseEurotripRequest({ ...base, flightBudget: 0 }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, flightBudget: "abc" }, TEST_NOW)).toMatchObject({ ok: false });
  });

  it("required destination: a city name in any form or a code, resolved by the search's destination parser", () => {
    expect(parseEurotripRequest({ ...base, requiredDestination: "Barcelona" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: "BCN" } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "Lisabon" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: "LIS" } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "BCN" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: "BCN" } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "LPA" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: "LPA" } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "  " }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: undefined } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "Bangkok" }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("evropských") });
    expect(parseEurotripRequest({ ...base, requiredDestination: "PRG" }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, requiredDestination: "Xyzzy" }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("neznáme") });
  });

  it("travel style and direct flights are soft preferences with defaults", () => {
    expect(parseEurotripRequest({ ...base, style: "sea", preferDirect: false }, TEST_NOW)).toMatchObject({ ok: true, request: { style: "sea", preferDirect: false } });
    expect(parseEurotripRequest({ ...base, style: "nonsense" }, TEST_NOW)).toMatchObject({ ok: true, request: { style: "any", preferDirect: true } });
  });

  it("summary sentence", () => {
    expect(describeEurotripSearch({ nightsMin: 7, nightsMax: 14, destinationsMin: 2, destinationsMax: 4, origins: [] })).toBe("Hledáme výhodnou cestu na 7–14 nocí přes 2–4 destinace.");
    expect(describeEurotripSearch({ nightsMin: 4, nightsMax: 4, destinationsMin: 2, destinationsMax: 2, origins: ["PRG"] })).toBe("Hledáme výhodnou cestu na 4 noci přes 2 destinace z Prahy.");
    expect(describeEurotripSearch({ nightsMin: 10, nightsMax: 20, destinationsMin: 3, destinationsMax: 6, origins: ["PRG", "VIE", "BRQ"] })).toBe(
      "Hledáme výhodnou cestu na 10–20 nocí přes 3–6 destinací z Prahy, Vídně nebo Brna.",
    );
  });
});
