import { describe, expect, it } from "vitest";
import { CreditBudget } from "@/lib/serpapi/budget";
import { memoryStore } from "@/lib/search/__tests__/replay";
import type { SearchResponse, SearchTripsInput } from "@/lib/search/types";
import { emptyCatalogue } from "../catalogue";
import { getDiscoveryConfig } from "../config";
import { recordStepRuns, selectScanSteps } from "../profileRotation";
import { runDiscoveryScan } from "../scanner";
import { buildDiscoverySteps, DISCOVERY_PROFILES, enabledProfiles } from "../serpapiProfiles";
import type { CatalogueState } from "../types";

const NOW = new Date("2026-12-04T09:00:00Z");
const EUROPEAN_STEP_IDS = [
  "cheap-europe:PRG", "cheap-europe:VIE", "weekend:PRG", "weekend:VIE", "beach:PRG", "beach:VIE", "warm:PRG",
  "regional:BRQ", "regional:PED", "regional:KTW", "regional:BTS", "last-minute:PRG", "last-minute:VIE", "summer:PRG", "summer:VIE",
];

describe("discovery profiles", () => {
  it("keeps the European profiles unchanged and appends long-haul ones", () => {
    const steps = buildDiscoverySteps(enabledProfiles({} as NodeJS.ProcessEnv), NOW);
    expect(steps.filter((s) => !s.longHaul).map((s) => s.id)).toEqual(EUROPEAN_STEP_IDS);
    expect(steps.filter((s) => s.longHaul).map((s) => s.id)).toEqual([
      "asia:PRG", "asia:VIE", "middle-east:PRG", "middle-east:VIE", "north-america:PRG", "north-america:VIE", "caribbean:PRG", "caribbean:VIE",
    ]);
    const cheap = steps.find((s) => s.id === "cheap-europe:PRG")!;
    expect(cheap.input.overrides).toMatchObject({ exploreScope: "europe", minNights: 5, maxNights: 10 });
    const asia = steps.find((s) => s.id === "asia:PRG")!;
    expect(asia.input.overrides).toMatchObject({ exploreScope: "asia", minNights: 10, maxNights: 21, origins: ["PRG"] });
    expect(asia.input.cleared).toEqual(["budget"]); // soft budget only, never a discovery filter
  });

  it("the worldwide profile is off unless listed (Explore without an area returns Europe)", () => {
    expect(enabledProfiles({} as NodeJS.ProcessEnv).some((p) => p.id === "long-haul")).toBe(false);
    expect(enabledProfiles({ DISCOVERY_SERPAPI_PROFILES: "long-haul,asia" } as unknown as NodeJS.ProcessEnv).map((p) => p.id)).toEqual(["asia", "long-haul"]);
    expect(DISCOVERY_PROFILES.filter((p) => p.longHaul).every((p) => p.origins.every((o) => o === "PRG" || o === "VIE"))).toBe(true);
  });
});

describe("bounded long-haul rotation", () => {
  const steps = buildDiscoverySteps(enabledProfiles({} as NodeJS.ProcessEnv), NOW);

  it("European steps first, in order; at most N long-haul steps, varied profiles", () => {
    const plan = selectScanSteps(steps, { maxLongHaulSteps: 2 });
    expect(plan.slice(0, EUROPEAN_STEP_IDS.length).map((s) => s.id)).toEqual(EUROPEAN_STEP_IDS);
    expect(plan.slice(EUROPEAN_STEP_IDS.length).map((s) => s.id)).toEqual(["asia:PRG", "middle-east:PRG"]);
    expect(selectScanSteps(steps, { maxLongHaulSteps: 0 }).some((s) => s.longHaul)).toBe(false);
    expect(selectScanSteps(steps, {}).filter((s) => s.longHaul)).toHaveLength(8);
  });

  it("least recently scanned long-haul steps come next", () => {
    let history = recordStepRuns(undefined, ["asia:PRG", "middle-east:PRG"], NOW);
    let plan = selectScanSteps(steps, { history, maxLongHaulSteps: 2 });
    expect(plan.filter((s) => s.longHaul).map((s) => s.id)).toEqual(["north-america:PRG", "caribbean:PRG"]);
    history = recordStepRuns(history, ["north-america:PRG", "caribbean:PRG"], new Date(NOW.getTime() + 3600000));
    plan = selectScanSteps(steps, { history, maxLongHaulSteps: 2 });
    expect(plan.filter((s) => s.longHaul).map((s) => s.id)).toEqual(["asia:VIE", "middle-east:VIE"]);
    history = recordStepRuns(history, ["asia:VIE", "middle-east:VIE", "north-america:VIE", "caribbean:VIE"], new Date(NOW.getTime() + 7200000));
    plan = selectScanSteps(steps, { history, maxLongHaulSteps: 2 });
    expect(plan.filter((s) => s.longHaul).map((s) => s.id)).toEqual(["asia:PRG", "middle-east:PRG"]); // oldest again
  });
});

function emptyResponse(input: SearchTripsInput): SearchResponse {
  return {
    parsedRequest: input as never,
    appliedFilters: input as never,
    exactResults: [],
    indicativeResults: [],
    relaxedResults: [],
    results: [],
    noActiveFlightProviders: false,
    providerStatuses: [],
    providerRunStatuses: [{ provider: "serpapi-explore", status: "success", durationMs: 0, resultCount: 0, warningCount: 0 }],
    providerWarnings: [],
    assumptions: [],
    unsupportedConstraints: [],
    relaxationMessages: [],
    featured: {},
    sandboxResults: [],
    searchOnlyResults: [],
    offTopicResults: [],
  };
}

describe("scanner: European coverage first, long-haul within the per-scan credit cap", () => {
  const config = { ...getDiscoveryConfig({ DISCOVERY_MIN_SCAN_INTERVAL_MINUTES: "0" } as unknown as NodeJS.ProcessEnv), delayBetweenProfilesMs: 0 };

  /** Fake search: every call costs 1 credit except the call indices in `free` (cached / out of Explore's window). */
  async function scan(store: ReturnType<typeof memoryStore<CatalogueState>>, free: number[], at: Date) {
    let calls = 0;
    const summary = await runDiscoveryScan({
      repository: store,
      config,
      serpapi: { profiles: enabledProfiles({} as NodeJS.ProcessEnv), creditBudget: new CreditBudget(15), maxLongHaulSteps: 2 },
      now: () => at,
      sleep: async () => {},
      search: async (input) => {
        if (!free.includes(calls)) input.overrides?.creditBudget?.spend(1);
        calls += 1;
        return emptyResponse(input);
      },
    });
    const ran = summary.profiles.filter((p) => p.status !== "skipped").map((p) => p.profileId);
    return { summary, ran, calls };
  }

  it("15 paid European steps use the whole cap → long-haul steps are skipped, not paid", async () => {
    const store = memoryStore<CatalogueState>(emptyCatalogue());
    const { summary, ran, calls } = await scan(store, [], NOW);
    expect(calls).toBe(15);
    expect(ran).toEqual(EUROPEAN_STEP_IDS);
    const longHaul = summary.profiles.slice(EUROPEAN_STEP_IDS.length);
    expect(longHaul.map((p) => p.profileId)).toEqual(["asia:PRG", "middle-east:PRG"]);
    expect(longHaul.every((p) => p.status === "skipped")).toBe(true);
    // Skipped steps are not recorded — they stay first in the rotation.
    expect((await store.read()).stepHistory?.["asia:PRG"]).toBeUndefined();
  });

  it("free European steps (summer out of window) leave room: 2 long-haul steps run, then the rotation moves on", async () => {
    const store = memoryStore<CatalogueState>(emptyCatalogue());
    const summer = [13, 14];
    const first = await scan(store, summer, NOW);
    expect(first.ran).toEqual([...EUROPEAN_STEP_IDS, "asia:PRG", "middle-east:PRG"]);
    expect(Object.keys((await store.read()).stepHistory ?? {})).toEqual(expect.arrayContaining(["asia:PRG", "middle-east:PRG", "cheap-europe:PRG"]));

    const second = await scan(store, summer, new Date(NOW.getTime() + 3600000));
    expect(second.ran).toEqual([...EUROPEAN_STEP_IDS, "north-america:PRG", "caribbean:PRG"]);
  });

  it("never more than N long-haul steps, even when every call is free", async () => {
    const store = memoryStore<CatalogueState>(emptyCatalogue());
    const everything = Array.from({ length: 40 }, (_, i) => i);
    const { ran } = await scan(store, everything, NOW);
    expect(ran.filter((id) => !EUROPEAN_STEP_IDS.includes(id))).toHaveLength(2);
  });
});
