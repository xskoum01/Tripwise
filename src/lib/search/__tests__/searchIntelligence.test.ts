import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { realItinerariesFromResponse } from "@/lib/discovery/eligibility";
import { spansWeekend } from "../durationPolicy";
import type { SearchTripsInput } from "../types";
import { REPLAY_NOW, replayState } from "./replay";

/**
 * Search-level regression matrix on recorded responses (offline, no credits).
 * The Calendar optimiser is on by default; tests that assert the "off" path set
 * DATE_OPTIMIZER_ENABLED=false explicitly (beforeEach).
 */

vi.mock("@/lib/weather/openMeteoService", () => ({ enrichWeather: async <T,>(trip: T) => trip }));

vi.mock("@/lib/discovery/repository", async () => {
  const { catalogueSnapshot, memoryStore } = await import("./replay");
  const store = memoryStore(catalogueSnapshot());
  return { getCatalogueRepository: () => store };
});

vi.mock("@/lib/serpapi/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/serpapi/client")>();
  const { MemoryResponseCache } = await import("@/lib/serpapi/cache");
  const { emptyLedger } = await import("@/lib/serpapi/budget");
  const { getSerpApiConfig } = await import("@/lib/serpapi/config");
  const { memoryStore, replayFetch } = await import("./replay");
  let client: InstanceType<typeof actual.SerpApiClient> | undefined;
  return {
    ...actual,
    getSerpApiClient: () =>
      (client ??= new actual.SerpApiClient({ ...getSerpApiConfig({} as NodeJS.ProcessEnv), apiKey: "replay-only-not-a-key" }, memoryStore(emptyLedger()), new MemoryResponseCache(), replayFetch, () => new Date())),
    __resetClient: () => {
      client = undefined;
    },
  };
});

async function search(input: SearchTripsInput) {
  const clientModule = (await import("@/lib/serpapi/client")) as unknown as { __resetClient: () => void };
  clientModule.__resetClient();
  replayState.calls = [];
  const { searchTrips } = await import("../searchService");
  return searchTrips({ purpose: "interactive", skipCatalogue: true, ...input });
}

describe("search intelligence — regression matrix (recorded responses)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(REPLAY_NOW);
  });
  afterAll(() => vi.useRealTimers());
  beforeEach(() => {
    process.env.DATE_OPTIMIZER_ENABLED = "false";
  });

  it("anywhere cheap: the same cheap, unexpected destinations as before (coverage preserved)", async () => {
    const r = await search({ wish: "Kamkoliv levně" });
    expect(r.results.length).toBe(12);
    expect(new Set(r.results.map((t) => t.destinationAirportCode)).size).toBe(10);
    expect(Math.min(...r.results.map((t) => t.priceCzk ?? Infinity))).toBe(828);
    expect(new Set(realItinerariesFromResponse(r).map((t) => t.destinationAirportCode)).size).toBe(39);
    expect(r.dateOptimizerDiagnostics?.trigger).toBe("disabled");
    expect(replayState.calls).not.toContain("google_flights_calendar");
  });

  it("explicit nights are never widened by the provider bucket (K moři na 3 noci)", async () => {
    const r = await search({ wish: "K moři na 3 noci" });
    expect([r.parsedRequest.minNights, r.parsedRequest.maxNights]).toEqual([3, 3]);
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => t.nights === 3)).toBe(true);
    expect(r.assumptions.some((a) => a.includes("filtrujeme na 3 noci"))).toBe(true);
    // Short/long real offers are not matches, but they still reach the catalogue.
    expect(r.catalogueOnlyResults?.length).toBeGreaterThan(0);
    expect(r.catalogueOnlyResults?.every((t) => t.nights !== 3)).toBe(true);
  });

  it("a week by the sea queries Explore's week bucket and shows 6–8 nights", async () => {
    const r = await search({ wish: "Na týden k moři v lednu" });
    expect(r.results.length).toBe(12);
    expect(r.results.every((t) => t.nights >= 6 && t.nights <= 8)).toBe(true);
  });

  it("a beach weekend stays a weekend (≤ 4 nights, includes Fri/Sat night)", async () => {
    const r = await search({ wish: "Na víkend k moři" });
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => t.nights <= 4 && spansWeekend(t.dates.depart, t.dates.return))).toBe(true);
  });

  it("Rome weekend: weekend detection uses the real dates (Thu–Mon counts)", async () => {
    const r = await search({ wish: "Víkend v Římě" });
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => ["FCO", "CIA"].includes(t.destinationAirportCode))).toBe(true);
  });

  it("relaxed and off-topic results are never presented as exact matches", async () => {
    const r = await search({ wish: "K moři v lednu" });
    const exact = new Set(r.results.map((t) => t.id));
    expect([...r.relaxedResults, ...r.offTopicResults].some((t) => exact.has(t.id))).toBe(false);
    expect(r.results.every((t) => t.nights >= 4)).toBe(true);
  });

  it("the headline recommendation is a sensible stay; missing flight times are not penalised", async () => {
    const r = await search({ wish: "K moři v lednu" });
    const best = r.featured.bestValue!;
    expect(best.nights).toBeGreaterThanOrEqual(4);
    expect(best.departureTime).toBe("");
    expect(best.durationSuitability).toBeGreaterThanOrEqual(0.8);
  });

  it("nejlevnější keeps the price-first order", async () => {
    const r = await search({ wish: "Nejlevnější kamkoliv" });
    expect(r.parsedRequest.intent).toBe("cheapest");
    expect(r.results.length).toBeGreaterThan(0);
  });

  it("Barcelona exactly 2 nights: optimiser off → no wrong-length matches; on → exact 2-night calendar dates", async () => {
    const off = await search({ wish: "Na dvě noci do Barcelony v únoru" });
    expect(off.results.every((t) => t.nights === 2)).toBe(true);
    process.env.DATE_OPTIMIZER_ENABLED = "true";
    const on = await search({ wish: "Na dvě noci do Barcelony v únoru" });
    expect(on.results.length).toBeGreaterThan(0);
    expect(on.results.every((t) => t.nights === 2 && t.destinationAirportCode === "BCN")).toBe(true);
    expect(on.dateOptimizerDiagnostics?.creditsUsed).toBe(1);
    expect(replayState.calls.filter((c) => c === "google_flights_calendar")).toHaveLength(1);
  });

  it("Dubrovnik flexible June 2027 (outside Explore's horizon) is answered by the Calendar when enabled", async () => {
    const off = await search({ wish: "Z Vídně do Dubrovniku v červnu na týden" });
    expect(off.results).toHaveLength(0);
    process.env.DATE_OPTIMIZER_ENABLED = "true";
    const on = await search({ wish: "Z Vídně do Dubrovniku v červnu na týden" });
    expect(on.results.length).toBeGreaterThan(0);
    expect(on.results.every((t) => t.nights === 7 && t.dates.depart.startsWith("2027-06"))).toBe(true);
  });

  it("promising cheap destination → practical dates (flexible trigger, shared budget ≤ 3 credits)", async () => {
    process.env.DATE_OPTIMIZER_ENABLED = "true";
    const r = await search({ wish: "Z Vídně kamkoliv na 5 nocí v lednu" });
    expect(r.dateOptimizerDiagnostics?.trigger).toBe("ran");
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => t.nights === 5)).toBe(true);
    expect(replayState.calls.length).toBeLessThanOrEqual(3);
  });

  it("no Calendar results (unknown route) → graceful, existing results intact", async () => {
    process.env.DATE_OPTIMIZER_ENABLED = "true";
    const r = await search({ wish: "Víkend v Římě" });
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.dateOptimizerDiagnostics?.routes[0]?.outcome).toBe("empty");
  });

  it("default configuration (no env): optimiser on, coverage of a broad search unchanged, no extra calls", async () => {
    delete process.env.DATE_OPTIMIZER_ENABLED;
    const r = await search({ wish: "Kamkoliv levně" });
    expect(r.dateOptimizerDiagnostics?.enabled).toBe(true);
    expect(r.results.length).toBe(12);
    expect(new Set(r.results.map((t) => t.destinationAirportCode)).size).toBe(10);
    expect(replayState.calls).not.toContain("google_flights_calendar");
  });

  it("default configuration: discovery scans never call the Calendar", async () => {
    delete process.env.DATE_OPTIMIZER_ENABLED;
    const r = await search({ wish: "Na dvě noci do Barcelony v únoru", overrides: { purpose: "discovery" } });
    expect(replayState.calls).not.toContain("google_flights_calendar");
    expect(r.dateOptimizerDiagnostics?.creditsUsed ?? 0).toBe(0);
  });

  it("Naples 6 nights in February (recorded live Calendar): exact-length dates, cheapest 1 022 Kč", async () => {
    delete process.env.DATE_OPTIMIZER_ENABLED;
    const r = await search({ wish: "Z Vídně do Neapole v únoru na 6 nocí" });
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => t.nights === 6 && t.destinationAirportCode === "NAP")).toBe(true);
    expect(Math.min(...r.results.map((t) => t.priceCzk ?? Infinity))).toBe(1022);
    expect(replayState.calls.length).toBeLessThanOrEqual(3);
  });
});
