import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import explore from "@/lib/serpapi/__tests__/fixtures/explore-prg.json";
import { exploreToItineraries, type ExploreResponse } from "@/lib/serpapi/normalize";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { CreditBudget } from "@/lib/serpapi/budget";
import { memoryStore } from "@/lib/search/__tests__/replay";
import type { ItineraryOption, OriginAirport, SearchResponse, SearchTripsInput } from "@/lib/search/types";
import { emptyCatalogue } from "../../catalogue";
import { getDiscoveryConfig } from "../../config";
import { runDiscoveryScan } from "../../scanner";
import { enabledProfiles } from "../../serpapiProfiles";
import type { CatalogueState } from "../../types";

/**
 * Discovery efficiency benchmark — SIMULATED (offline, zero provider requests).
 * The real scanner, rotation, credit cap and catalogue merge run against a fake
 * provider whose yields come from the live benchmark in docs/SERPAPI.md where
 * measured; the rest are labelled assumptions. The same offers come back on every
 * scan (repetitive responses), so later scans mostly re-confirm known offers.
 */

/** Priced offers per paid Explore call. */
const YIELD: Record<string, { offers: number; source: "measured" | "assumed" }> = {
  "cheap-europe:PRG": { offers: 47, source: "measured" }, // live #1
  "cheap-europe:VIE": { offers: 47, source: "measured" }, // live #2
  "regional:BRQ": { offers: 1, source: "measured" }, // live #4: 64 destinations, 1 priced
  "regional:PED": { offers: 2, source: "measured" }, // live #3
  "regional:KTW": { offers: 10, source: "assumed" },
  "regional:BTS": { offers: 10, source: "assumed" },
  "weekend:PRG": { offers: 25, source: "assumed" }, // live #5 priced 54 for PRG+VIE+BTS together
  "weekend:VIE": { offers: 25, source: "assumed" },
};
const DEFAULT_YIELD = { offers: 20, source: "assumed" as const };
/** Long-haul: Asia priced 31 once (probe 2026-12-04), later scans returned "Fully empty"; others unmeasured → empty. */
const longHaulYield = (stepId: string, runIndex: number) => (stepId === "asia:PRG" && runIndex === 0 ? 31 : 0);

const template = exploreToItineraries(explore as ExploreResponse, "PRG", { currency: "CZK", maxResults: 1 }).map(normalizeCurrency)[0];

const code = (n: number) => [Math.floor(n / 676) % 26, Math.floor(n / 26) % 26, n % 26].map((i) => String.fromCharCode(65 + i)).join("");
/** Each step reaches its own destinations (distinct synthetic codes), the same ones on every scan. */
function trips(stepId: string, origin: OriginAirport, count: number): ItineraryOption[] {
  const base = [...stepId].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9000, 7) ;
  return Array.from({ length: count }, (_, k) => ({ ...template, id: `${stepId}-${k}`, origin, destinationAirportCode: code(base + k), destination: `Cíl ${code(base + k)}`, priceCzk: 1000 + k * 37, sourceDataAt: undefined }));
}

function response(input: SearchTripsInput, results: ItineraryOption[]): SearchResponse {
  return {
    parsedRequest: input as never, appliedFilters: input as never, exactResults: [], indicativeResults: results, relaxedResults: [], results: [],
    noActiveFlightProviders: false, providerStatuses: [], providerRunStatuses: [{ provider: "serpapi-explore", status: "success", durationMs: 0, resultCount: results.length, warningCount: 0 }],
    providerWarnings: [], assumptions: [], unsupportedConstraints: [], relaxationMessages: [], featured: {}, sandboxResults: [], searchOnlyResults: [], offTopicResults: [],
  };
}

async function simulate(deferUnproductive: boolean, scans = 8) {
  const store = memoryStore<CatalogueState>(emptyCatalogue());
  const config = { ...getDiscoveryConfig({ DISCOVERY_MIN_SCAN_INTERVAL_MINUTES: "0", DISCOVERY_OFFER_TTL_HOURS: "200" } as unknown as NodeJS.ProcessEnv), delayBetweenProfilesMs: 0 };
  const runsPerStep: Record<string, number> = {};
  const totals = { credits: 0, added: 0, updated: 0, creditsOnLowYield: 0, longHaulRuns: 0, deferred: 0 };
  for (let s = 0; s < scans; s += 1) {
    const at = new Date(Date.parse("2026-12-05T06:00:00Z") + s * 12 * 3_600_000);
    const budget = new CreditBudget(15);
    const summary = await runDiscoveryScan({
      repository: store,
      config,
      now: () => at,
      sleep: async () => {},
      serpapi: { profiles: enabledProfiles({} as NodeJS.ProcessEnv), creditBudget: budget, maxLongHaulSteps: 2, deferUnproductive },
      search: async (input) => {
        const origin = input.overrides?.origins?.[0] as OriginAirport;
        const profile = enabledProfiles({} as NodeJS.ProcessEnv).find((p) => p.origins.includes(origin) && p.scope === input.overrides?.exploreScope && p.nights[0] === input.overrides?.minNights && p.destinationMode === input.overrides?.destinationMode && p.month === input.overrides?.targetMonth);
        const stepId = `${profile?.id}:${origin}`;
        // July is beyond Explore's 6-month window in December: the summer steps are free and empty.
        if (profile?.id === "summer") return response(input, []);
        input.overrides?.creditBudget?.spend(1);
        const runIndex = runsPerStep[stepId] ?? 0;
        runsPerStep[stepId] = runIndex + 1;
        const count = profile?.longHaul ? longHaulYield(stepId, runIndex) : (YIELD[stepId] ?? DEFAULT_YIELD).offers;
        return response(input, trips(stepId, origin, count));
      },
    });
    totals.credits += budget.used;
    totals.added += summary.added;
    totals.updated += summary.updated;
    totals.creditsOnLowYield += summary.profiles.filter((p) => (YIELD[p.profileId]?.offers ?? 99) <= 1).reduce((sum, p) => sum + (p.charged ?? 0), 0);
    totals.longHaulRuns += summary.profiles.filter((p) => /^(asia|middle-east|north-america|caribbean):/.test(p.profileId) && p.status !== "skipped").length;
    totals.deferred += summary.profiles.filter((p) => p.message?.startsWith("Odloženo")).length;
  }
  const state = await store.read();
  return { ...totals, offers: state.offers.length, destinations: new Set(state.offers.map((o) => o.destinationCode)).size, offersPerCredit: +(state.offers.length / totals.credits).toFixed(2), observationsPerCredit: +((totals.added + totals.updated) / totals.credits).toFixed(2) };
}

describe("discovery efficiency benchmark (simulated, 8 scans every 12 h)", () => {
  it("defers only persistently empty steps, keeps every unique offer and spends fewer credits", async () => {
    const original = await simulate(false);
    const adaptive = await simulate(true);
    if (process.env.BENCHMARK_OUT) writeFileSync(process.env.BENCHMARK_OUT, JSON.stringify({ assumptions: { YIELD, DEFAULT_YIELD, longHaul: "asia:PRG 31 on first run, then empty; other long-haul empty" }, original, adaptive }, null, 2));
    expect(adaptive.offers).toBe(original.offers); // no unique offer lost
    expect(adaptive.credits).toBeLessThan(original.credits);
    expect(adaptive.creditsOnLowYield).toBeLessThan(original.creditsOnLowYield);
    expect(adaptive.creditsOnLowYield).toBeGreaterThan(0); // minimum exploration: still checked every 72 h
    expect(adaptive.offersPerCredit).toBeGreaterThan(original.offersPerCredit);
  });
});
