import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { realItinerariesFromResponse } from "@/lib/discovery/eligibility";
import { regionOfCountry } from "@/lib/destinations/regions";
import type { SearchTripsInput } from "../types";
import { REPLAY_NOW, replayState } from "./replay";

/**
 * Worldwide searches on recorded Explore responses (probes 2026-12-04:
 * Asia from Prague, North America from Vienna). Offline, no credits.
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

async function discovery(stepId: string) {
  const { buildDiscoverySteps, DISCOVERY_PROFILES } = await import("@/lib/discovery/serpapiProfiles");
  const step = buildDiscoverySteps(DISCOVERY_PROFILES, REPLAY_NOW).find((s) => s.id === stepId);
  expect(step).toBeDefined();
  return search(step!.input);
}

describe("worldwide search (recorded region responses)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(REPLAY_NOW);
  });
  afterAll(() => vi.useRealTimers());

  it("„Asie“ → Explore Asia area, long-haul lengths, no default flight budget, junk filtered", async () => {
    const r = await search({ wish: "Asie" });
    expect(r.parsedRequest.exploreScope).toBe("asia");
    expect(r.parsedRequest.durationPolicy?.intent).toBe("longHaul");
    expect(r.parsedRequest.maxBudget).toBeUndefined();
    expect(r.serpapiDiagnostics?.strategy).toBe("flexible");
    expect(replayState.calls.filter((c) => c === "google_travel_explore")).toHaveLength(2);
    expect(r.results.length).toBeGreaterThanOrEqual(10);
    for (const trip of r.results) {
      expect(["asia", "middle-east", "indian-ocean"]).toContain(regionOfCountry(trip.country));
      expect(trip.dates.depart >= "2026-12-06").toBe(true);
      expect(trip.nights).toBeGreaterThanOrEqual(7);
      expect(trip.priceCzk).toBeLessThan(60000);
    }
    const codes = r.results.map((t) => t.destinationAirportCode);
    expect(codes).toContain("BKK");
    expect(codes).not.toContain("MFM"); // Macao 105 767 Kč departing today
    expect(codes).not.toContain("AYT"); // Antalya is Europe for Czech travellers, not "Asie"
  });

  it("„Karibik“ → North America area narrowed to the Caribbean", async () => {
    const r = await search({ wish: "Karibik v lednu z Vídně" });
    expect(r.parsedRequest.exploreScope).toBe("caribbean");
    expect(r.parsedRequest.origins).toEqual(["VIE"]);
    // North America area returns the USA and Canada too — only the Caribbean (Punta Cana, January) matches.
    expect(r.results.map((t) => t.destinationAirportCode)).toEqual(["PUJ"]);
    expect(realItinerariesFromResponse(r).every((t) => ["CUN", "PUJ"].includes(t.destinationAirportCode))).toBe(true);
  });

  it("a named long-haul country goes to Google Flights (specific route), not Explore regions", async () => {
    const r = await search({ wish: "Thajsko v únoru" });
    expect(r.parsedRequest.destinationCodes).toEqual(["BKK", "HKT"]);
    expect(r.serpapiDiagnostics?.strategy).toBe("specific");
    expect(r.parsedRequest.durationPolicy?.intent).toBe("longHaul");
    expect(r.parsedRequest.minNights).toBe(7);
  });

  it("discovery asia:PRG stores real Asian long-haul offers (incl. unknown airports), never the junk", async () => {
    const real = realItinerariesFromResponse(await discovery("asia:PRG"));
    expect(real.length).toBeGreaterThan(15);
    expect(real.every((t) => t.nights >= 10 && t.nights <= 21)).toBe(true);
    expect(real.some((t) => t.destinationAirportCode === "PEK" && t.destination === "Peking" && t.country === "Čína")).toBe(true);
    expect(real.some((t) => ["MFM", "SVX", "UDR", "COK", "SUB", "OVB", "DJJ"].includes(t.destinationAirportCode))).toBe(false);
  });

  it("discovery north-america:VIE keeps one Miami (MIA served by two Explore destinations)", async () => {
    const r = await discovery("north-america:VIE");
    const all = [...r.results, ...(r.catalogueOnlyResults ?? [])].filter((t) => t.destinationAirportCode === "MIA");
    expect(all.length).toBeLessThanOrEqual(1);
    const real = realItinerariesFromResponse(r);
    expect(real.some((t) => t.destinationAirportCode === "BOS")).toBe(true);
    // Matches respect the profile length; longer real offers still feed the catalogue (never thrown away).
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results.every((t) => t.nights >= 7 && t.nights <= 14)).toBe(true);
    expect(real.length).toBeGreaterThan(r.results.length);
  });

  it("discovery middle-east:PRG keeps only the Middle East (other Asian offers are not catalogued from this step)", async () => {
    const real = realItinerariesFromResponse(await discovery("middle-east:PRG"));
    expect(real.length).toBeGreaterThan(0);
    expect(real.every((t) => regionOfCountry(t.country) === "middle-east")).toBe(true);
  });

  it("Europe is unchanged: a flexible wish still searches the Europe area", async () => {
    const r = await search({ wish: "Kamkoliv levně" });
    expect(r.parsedRequest.exploreScope).toBeUndefined();
    expect(r.parsedRequest.maxBudget).toBe(7000);
    expect(r.results.length).toBe(12);
  });
});
