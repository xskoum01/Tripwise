import { describe, expect, it } from "vitest";
import { EUROTRIP_HARD_MAX_CREDITS, getEurotripConfig, isEurotripLiveSearchAvailable } from "../config";
import { parseEurotripRequest, selectableMonths } from "../request";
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

describe("request parsing", () => {
  const base = { origins: ["PRG"], dateMode: "month", month: "2027-03", nightsMin: 7, nightsMax: 10, destinations: 2 };

  it("offers the next six months", () => {
    expect(selectableMonths(TEST_NOW)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]);
  });

  it("month mode → departure window = the month", () => {
    const parsed = parseEurotripRequest(base, TEST_NOW);
    expect(parsed).toMatchObject({ ok: true, request: { departureWindow: { from: "2027-03-01", to: "2027-03-31" }, nights: { min: 7, max: 10 }, destinations: 2, minNightsPerStop: 2, returnTo: "same" } });
  });

  it("range mode → departures leave room for the shortest trip; the return is bounded", () => {
    const parsed = parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2027-03-01", dateTo: "2027-03-20" }, TEST_NOW);
    expect(parsed).toMatchObject({ ok: true, request: { departureWindow: { from: "2027-03-01", to: "2027-03-13" }, latestReturn: "2027-03-20" } });
  });

  it("drops unknown airports, clamps numbers and validates the required destination", () => {
    const parsed = parseEurotripRequest({ ...base, origins: ["prg", "XXX", "VIE", "VIE"], nightsMax: 99, destinations: 7, flightBudget: 50, requiredDestination: "bcn", minNightsPerStop: 0 }, TEST_NOW);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.request.origins).toEqual(["PRG", "VIE"]);
    expect(parsed.request.nights.max).toBe(21);
    expect(parsed.request.destinations).toBe(2);
    expect(parsed.request.maxFlightBudgetPerPerson).toBe(1000);
    expect(parsed.request.requiredDestination).toBe("BCN");
    expect(parsed.request.minNightsPerStop).toBe(1);
    expect(parseEurotripRequest({ ...base, requiredDestination: "PRG" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: undefined } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "BKK" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: undefined } });
    expect(parseEurotripRequest({ ...base, requiredDestination: "LPA" }, TEST_NOW)).toMatchObject({ ok: true, request: { requiredDestination: "LPA" } });
  });

  it("rejects impossible input with a Czech message", () => {
    expect(parseEurotripRequest({ ...base, origins: [] }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, month: "2028-01" }, TEST_NOW)).toMatchObject({ ok: false });
    expect(parseEurotripRequest({ ...base, destinations: 3, minNightsPerStop: 5, nightsMax: 10 }, TEST_NOW)).toMatchObject({ ok: false, error: expect.stringContaining("15 nocí") });
    expect(parseEurotripRequest({ ...base, dateMode: "range", dateFrom: "2027-03-01", dateTo: "2027-03-04" }, TEST_NOW)).toMatchObject({ ok: false });
  });

  it("raises the minimum length so every stop gets its minimum stay", () => {
    const parsed = parseEurotripRequest({ ...base, destinations: 3, nightsMin: 4, nightsMax: 12, minNightsPerStop: 3 }, TEST_NOW);
    expect(parsed).toMatchObject({ ok: true, request: { nights: { min: 9, max: 12 } } });
  });
});
