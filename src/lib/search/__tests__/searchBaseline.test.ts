import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { SearchResponse, SearchTripsInput } from "@/lib/search/types";
import { catalogueSnapshot, replayState } from "./replay";

/**
 * Offline regression baseline for search quality.
 *
 * Replays identical recorded SerpApi responses (no network, no credits) for a
 * fixed scenario matrix and measures what the search engine makes of them.
 * The same file runs unchanged on main and on the feature branch, so the
 * numbers are directly comparable. Set BASELINE_OUT=<file> to write the
 * metrics as JSON; BASELINE_OPTIMIZER=true enables the Calendar optimiser
 * (feature branch only — replays recorded Calendar responses).
 */

const NOW = new Date("2026-12-04T09:00:00Z");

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
  const newClient = () =>
    new actual.SerpApiClient({ ...getSerpApiConfig({} as NodeJS.ProcessEnv), apiKey: "replay-only-not-a-key" }, memoryStore(emptyLedger()), new MemoryResponseCache(), replayFetch, () => new Date());
  return {
    ...actual,
    getSerpApiClient: () => (client ??= newClient()),
    __resetClient: () => {
      client = undefined;
    },
  };
});

const state = replayState;

type Scenario = { id: string; label: string; input: SearchTripsInput; expectedNights: [number, number] };

const SCENARIOS: Scenario[] = [
  { id: "anywhere-cheap", label: "Kamkoliv levně", input: { wish: "Kamkoliv levně" }, expectedNights: [2, 7] },
  { id: "prg-anywhere", label: "Z Prahy kamkoliv", input: { wish: "Z Prahy kamkoliv" }, expectedNights: [2, 7] },
  { id: "ped-anywhere", label: "Z Pardubic kamkoliv", input: { wish: "Z Pardubic kamkoliv" }, expectedNights: [2, 7] },
  { id: "beach-january", label: "K moři v lednu", input: { wish: "K moři v lednu" }, expectedNights: [5, 8] },
  { id: "beach-june", label: "K moři v červnu", input: { wish: "K moři v červnu" }, expectedNights: [5, 8] },
  { id: "week-beach", label: "Na týden k moři v lednu", input: { wish: "Na týden k moři v lednu" }, expectedNights: [6, 8] },
  { id: "weekend-beach", label: "Na víkend k moři", input: { wish: "Na víkend k moři" }, expectedNights: [3, 4] },
  { id: "rome-weekend", label: "Víkend v Římě", input: { wish: "Víkend v Římě" }, expectedNights: [2, 4] },
  { id: "barcelona-2n", label: "Na dvě noci do Barcelony v únoru", input: { wish: "Na dvě noci do Barcelony v únoru" }, expectedNights: [2, 2] },
  { id: "beach-3n", label: "K moři na 3 noci", input: { wish: "K moři na 3 noci" }, expectedNights: [3, 3] },
  { id: "dubrovnik-june", label: "Z Vídně do Dubrovniku v červnu na týden", input: { wish: "Z Vídně do Dubrovniku v červnu na týden" }, expectedNights: [6, 8] },
  { id: "city-break", label: "City break v únoru", input: { wish: "City break v únoru" }, expectedNights: [2, 3] },
  { id: "vie-5n-january", label: "Z Vídně kamkoliv na 5 nocí v lednu", input: { wish: "Z Vídně kamkoliv na 5 nocí v lednu" }, expectedNights: [5, 5] },
  // Search & Discovery audit 2026-12-04: exact dates, connections, party budget.
  { id: "rome-exact-dates", label: "Do Říma od 4. do 8. února", input: { wish: "Do Říma od 4. do 8. února" }, expectedNights: [4, 4] },
  { id: "rome-exact-max1", label: "Řím 4.–8. února, max 1 přestup", input: { wish: "Řím 4.–8. února, max 1 přestup" }, expectedNights: [4, 4] },
  { id: "rome-direct-plural", label: "Do Říma 4.–8. února, jen přímé lety", input: { wish: "Do Říma 4.–8. února, jen přímé lety" }, expectedNights: [4, 4] },
  { id: "beach-for-two-total", label: "K moři v lednu na týden pro dva, celý výlet do 30000 Kč", input: { wish: "K moři v lednu na týden pro dva, celý výlet do 30000 Kč" }, expectedNights: [6, 8] },
];

type Metrics = {
  id: string;
  label: string;
  requestNights: string;
  validOffers: number;
  shownMatches: number;
  uniqueDestinations: number;
  uniqueDestinationsAllReal: number;
  origins: string[];
  cheapestMatchCzk?: number;
  nights: Record<string, number>;
  relevantMatches: number;
  credits: number;
  calls: Record<string, number>;
  ms: number;
  alternatives: number;
  optimizer?: unknown;
};

const results: Metrics[] = [];
let catalogueMetrics: Record<string, unknown> = {};

function countBy(values: Array<string | number>): Record<string, number> {
  return values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [String(v)]: (acc[String(v)] ?? 0) + 1 }), {});
}

describe("search regression baseline (recorded responses, offline)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    process.env.DATE_OPTIMIZER_ENABLED = process.env.BASELINE_OPTIMIZER === "true" ? "true" : "false";
  });
  afterAll(() => {
    vi.useRealTimers();
    const out = process.env.BASELINE_OUT;
    if (out) writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), optimizer: process.env.BASELINE_OPTIMIZER === "true", scenarios: results, catalogue: catalogueMetrics }, null, 2));
  });

  for (const scenario of SCENARIOS) {
    it(scenario.id, async () => {
      const clientModule = (await import("@/lib/serpapi/client")) as unknown as { __resetClient: () => void };
      clientModule.__resetClient();
      state.calls = [];
      const { searchTrips } = await import("@/lib/search/searchService");
      const { realItinerariesFromResponse } = await import("@/lib/discovery/eligibility");
      const started = performance.now();
      const response: SearchResponse = await searchTrips({ ...scenario.input, purpose: "interactive", skipCatalogue: true });
      const ms = Math.round(performance.now() - started);
      const real = realItinerariesFromResponse(response);
      const matches = response.results.filter((t) => t.priceCzk !== undefined);
      const [lo, hi] = scenario.expectedNights;
      results.push({
        id: scenario.id,
        label: scenario.label,
        requestNights: `${response.parsedRequest.minNights}–${response.parsedRequest.maxNights}`,
        validOffers: real.length,
        shownMatches: matches.length,
        uniqueDestinations: new Set(matches.map((t) => t.destinationAirportCode)).size,
        uniqueDestinationsAllReal: new Set(real.map((t) => t.destinationAirportCode)).size,
        origins: [...new Set(matches.map((t) => t.origin))].sort(),
        cheapestMatchCzk: matches.length ? Math.min(...matches.map((t) => t.priceCzk ?? Infinity)) : undefined,
        nights: countBy(matches.map((t) => t.nights)),
        relevantMatches: matches.filter((t) => t.nights >= lo && t.nights <= hi).length,
        credits: state.calls.length,
        calls: countBy(state.calls),
        ms,
        alternatives: response.relaxedResults.length + response.offTopicResults.length,
        optimizer: (response as { dateOptimizerDiagnostics?: unknown }).dateOptimizerDiagnostics,
      });
      expect(response.parsedRequest).toBeDefined();
    });
  }

  // Discovery scan intake (what "Obnovit katalog" would store) — must not shrink.
  for (const stepId of ["cheap-europe:PRG", "cheap-europe:VIE", "weekend:PRG", "weekend:VIE", "beach:PRG", "summer:PRG", "regional:PED"]) {
    it(`discovery ${stepId}`, async () => {
      const clientModule = (await import("@/lib/serpapi/client")) as unknown as { __resetClient: () => void };
      clientModule.__resetClient();
      state.calls = [];
      const { searchTrips } = await import("@/lib/search/searchService");
      const { realItinerariesFromResponse } = await import("@/lib/discovery/eligibility");
      const { buildDiscoverySteps, DISCOVERY_PROFILES } = await import("@/lib/discovery/serpapiProfiles");
      const step = buildDiscoverySteps(DISCOVERY_PROFILES, NOW).find((s) => s.id === stepId);
      expect(step).toBeDefined();
      const started = performance.now();
      const response = await searchTrips(step!.input);
      const ms = Math.round(performance.now() - started);
      const real = realItinerariesFromResponse(response);
      results.push({
        id: `discovery:${stepId}`,
        label: `Objevování ${stepId}`,
        requestNights: `${response.parsedRequest.minNights}–${response.parsedRequest.maxNights}`,
        validOffers: real.length,
        shownMatches: response.results.length,
        uniqueDestinations: new Set(response.results.map((t) => t.destinationAirportCode)).size,
        uniqueDestinationsAllReal: new Set(real.map((t) => t.destinationAirportCode)).size,
        origins: [...new Set(real.map((t) => t.origin))].sort(),
        cheapestMatchCzk: real.length ? Math.min(...real.map((t) => t.priceCzk ?? Infinity)) : undefined,
        nights: countBy(real.map((t) => t.nights)),
        relevantMatches: real.length,
        credits: state.calls.length,
        calls: countBy(state.calls),
        ms,
        alternatives: response.relaxedResults.length + response.offTopicResults.length,
      });
    });
  }

  it("catalogue representative offers", async () => {
    const { groupByDestination } = await import("@/lib/discovery/browse");
    const offers = catalogueSnapshot().offers as CatalogueOffer[];
    const groups = groupByDestination(offers);
    const primaries = groups.map((g) => g.primary);
    catalogueMetrics = {
      offers: offers.length,
      destinations: groups.length,
      origins: countBy(offers.map((o) => o.origin)),
      offerNights: countBy(offers.map((o) => o.nights)),
      representativeNights: countBy(primaries.map((o) => o.nights)),
      representativeOneNight: primaries.filter((o) => o.nights <= 1).length,
      representativeAvgPriceCzk: Math.round(primaries.reduce((s, o) => s + o.priceCzk, 0) / Math.max(1, primaries.length)),
      cheapestCzk: Math.min(...offers.map((o) => o.priceCzk)),
    };
    expect(groups.length).toBeGreaterThan(0);
  });
});
