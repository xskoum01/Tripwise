import { describe, expect, it } from "vitest";
import { DEFAULT_EXCLUDED_ROUTES } from "@/lib/discovery/routeRelevance";
import { CreditBudget } from "@/lib/serpapi/budget";
import { runEurotripSearch } from "../search";
import type { PlannerSettings } from "../routePlanner";
import type { EurotripSearchRequest } from "../types";
import { FixtureEdgeProvider, leg, recordedWorld, TEST_NOW, type FixtureData } from "./fixtureProvider";

const settings: PlannerSettings = { beamWidth: 2, maxOrigins: 2, minHopKm: 300, minDaysAhead: 2, excludedRoutes: DEFAULT_EXCLUDED_ROUTES };

function request(overrides: Partial<EurotripSearchRequest> = {}): EurotripSearchRequest {
  return {
    origins: ["PRG"],
    departureWindow: { from: "2027-03-01", to: "2027-03-31" },
    nights: { min: 7, max: 12 },
    destinations: { min: 2, max: 2 },
    minNightsPerStop: 2,
    preferDirect: false,
    style: "any",
    ...overrides,
  };
}

async function search(world: FixtureData, req: EurotripSearchRequest, cap = 6, failures: ConstructorParameters<typeof FixtureEdgeProvider>[2] = []) {
  const budget = new CreditBudget(cap);
  const provider = new FixtureEdgeProvider(world, budget, failures);
  const result = await runEurotripSearch(req, { provider, credits: budget, creditCap: cap, settings, now: TEST_NOW });
  return { result, provider, budget };
}

const route = (legs: Array<{ from: string; to: string }>) => [legs[0].from, ...legs.map((l) => l.to)].join(">");

describe("Eurotrip planner — two destinations (recorded p4/p5 + synthetic)", () => {
  it("finds Prague → Barcelona → Milan → Prague from real dated one-way offers", async () => {
    const { result, budget } = await search(recordedWorld(), request());
    expect(result.status).toBe("ok");
    const cheapest = result.cards.find((c) => c.roles.includes("cheapest"))!.itinerary;
    expect(route(cheapest.legs)).toBe("PRG>BCN>MXP>PRG");
    expect(cheapest.legs.map((l) => l.date)).toEqual(["2027-03-05", "2027-03-10", "2027-03-15"]);
    expect(cheapest.legs.map((l) => l.priceCzk)).toEqual([1290, 390, 609]);
    expect(cheapest.stays.map((s) => [s.code, s.arriveDate, s.departDate, s.nights])).toEqual([
      ["BCN", "2027-03-05", "2027-03-10", 5],
      ["MXP", "2027-03-10", "2027-03-15", 5],
    ]);
    expect(cheapest.metrics).toMatchObject({ flightTotalCzk: 2289, totalNights: 10, countries: 2, flights: 3, returnToOrigin: true });
    expect(budget.used).toBeLessThanOrEqual(6);
    expect(result.diagnostics?.creditsUsed).toBe(budget.used);
  });

  it("never returns more than three cards, each a different route", async () => {
    const { result } = await search(recordedWorld(), request());
    expect(result.cards.length).toBeGreaterThan(0);
    expect(result.cards.length).toBeLessThanOrEqual(3);
    const routes = result.cards.map((c) => route(c.itinerary.legs.slice(0, -1)));
    expect(new Set(routes).size).toBe(routes.length);
    expect(result.cards.flatMap((c) => c.roles).sort()).toEqual(expect.arrayContaining(["cheapest", "recommended"]));
  });

  it("does not use regional hops or home airports as stops (Vienna from Prague)", async () => {
    const { result } = await search(recordedWorld(), request());
    for (const card of result.cards) expect(card.itinerary.stays.map((s) => s.code)).not.toContain("VIE");
  });

  it("flexible month: Explore is asked for the month, onward legs for a balanced day", async () => {
    const { provider } = await search(recordedWorld(), request());
    const first = provider.calls[0];
    expect(first).toMatchObject({ kind: "explore", from: "PRG", window: { from: "2027-03-01", to: "2027-03-31" } });
    expect(first.preferredDate).toBeUndefined();
    const onward = provider.calls.find((c) => c.kind === "explore" && c.from === "BCN")!;
    expect(onward.preferredDate).toBe("2027-03-10"); // 5 nights ≈ (7+12)/2 / 2
    expect(onward.window).toEqual({ from: "2027-03-07", to: "2027-03-15" });
  });

  it("date range: the whole trip stays inside the range", async () => {
    const { result } = await search(recordedWorld(), request({ departureWindow: { from: "2027-03-01", to: "2027-03-07" }, latestReturn: "2027-03-14", nights: { min: 7, max: 10 } }));
    for (const card of result.cards) expect(card.itinerary.legs[card.itinerary.legs.length - 1].date <= "2027-03-14").toBe(true);
  });
});

describe("Eurotrip planner — three destinations", () => {
  const world: FixtureData = {
    explore: {
      PRG: [leg("PRG", "BCN", "2027-03-05", 1000), leg("PRG", "FCO", "2027-03-04", 900)],
      BCN: [leg("BCN", "MXP", "2027-03-08", 400), leg("BCN", "NCE", "2027-03-08", 500)],
      FCO: [leg("FCO", "ATH", "2027-03-07", 1200)],
      MXP: [leg("MXP", "NAP", "2027-03-11", 600)],
      NCE: [leg("NCE", "LIS", "2027-03-11", 1500)],
      ATH: [],
    },
    routes: { "NAP-PRG": [leg("NAP", "PRG", "2027-03-14", 900)] },
  };

  it("chains three stops with minimum stays and a flight home", async () => {
    const { result, budget } = await search(world, request({ destinations: { min: 3, max: 3 }, nights: { min: 9, max: 12 } }), 10);
    expect(result.cards).toHaveLength(1);
    const it3 = result.cards[0].itinerary;
    expect(route(it3.legs)).toBe("PRG>BCN>MXP>NAP>PRG");
    expect(it3.stays.map((s) => s.nights)).toEqual([3, 3, 3]);
    expect(it3.metrics.flightTotalCzk).toBe(2900);
    expect(it3.metrics.flights).toBe(4);
    expect(budget.used).toBeLessThanOrEqual(10);
  });

  it("stays within the default cap of 6 credits for three destinations", async () => {
    const { budget, result } = await search(world, request({ destinations: { min: 3, max: 3 }, nights: { min: 9, max: 12 } }), 6);
    expect(budget.used).toBeLessThanOrEqual(6);
    expect(result.cards.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Eurotrip planner — constraints", () => {
  it("required destination: asks for the route directly when the overview lacks it", async () => {
    const world = recordedWorld();
    world.routes["PRG-MAD"] = [leg("PRG", "MAD", "2027-03-05", 1500)];
    world.explore.MAD = [leg("MAD", "LIS", "2027-03-09", 700)];
    world.routes["LIS-PRG"] = [leg("LIS", "PRG", "2027-03-14", 1800)];
    const { result, provider } = await search(world, request({ requiredDestination: "MAD" }));
    expect(provider.calls.some((c) => c.kind === "route" && c.from === "PRG" && c.to === "MAD")).toBe(true);
    expect(result.cards.length).toBeGreaterThan(0);
    for (const card of result.cards) expect(card.itinerary.stays.map((s) => s.code)).toContain("MAD");
  });

  it("multiple departure airports: each origin is explored and the trip returns to a selected airport", async () => {
    const world = recordedWorld();
    world.explore.VIE = [leg("VIE", "BCN", "2027-03-06", 800)];
    world.routes["MXP-VIE"] = [leg("MXP", "VIE", "2027-03-15", 500)];
    const { result, provider } = await search(world, request({ origins: ["PRG", "VIE"] }), 8);
    expect(provider.calls.filter((c) => c.kind === "explore" && (c.from === "PRG" || c.from === "VIE")).map((c) => c.from)).toEqual(["PRG", "VIE"]);
    expect(result.coverage).toEqual({ searched: ["PRG", "VIE"], cached: [], skipped: [] });
    for (const card of result.cards) expect(["PRG", "VIE"]).toContain(card.itinerary.returnAirport);
  });

  it("flight home: one selected airport → back there; several → the cheapest selected one incl. ground transport", async () => {
    const world: FixtureData = {
      explore: { PRG: [leg("PRG", "BCN", "2027-03-05", 1000)], VIE: [], BCN: [leg("BCN", "MXP", "2027-03-10", 400)] },
      routes: { "MXP-PRG": [leg("MXP", "PRG", "2027-03-15", 3000)], "MXP-VIE": [leg("MXP", "VIE", "2027-03-15", 500)], "MXP-BRQ": [leg("MXP", "BRQ", "2027-03-15", 100)] },
    };
    const single = await search(world, request({ origins: ["PRG"] }), 8);
    expect(single.result.cards[0].itinerary.returnAirport).toBe("PRG");
    expect(single.provider.calls.some((c) => c.kind === "route" && c.to !== "PRG")).toBe(false);

    const both = await search(world, request({ origins: ["PRG", "VIE"] }), 8);
    const it2 = both.result.cards[0].itinerary;
    // 500 Kč + getting home from Vienna beats 3 000 Kč to Prague; Brno (not selected) is never used.
    expect(it2.returnAirport).toBe("VIE");
    expect(it2.metrics.returnToOrigin).toBe(false);
    expect(it2.warnings.join(" ")).toContain("Návrat do Vídně");
    expect(it2.costLines.some((line) => line.label === "Cesta na letiště Praha a z letiště Vídeň")).toBe(true);
    expect(both.provider.calls.some((c) => c.kind === "route" && c.to === "BRQ")).toBe(false);
  });

  it("flight budget per person prunes expensive routes", async () => {
    const { result } = await search(recordedWorld(), request({ maxFlightBudgetPerPerson: 2500 }));
    for (const card of result.cards) expect(card.itinerary.metrics.flightTotalCzk).toBeLessThanOrEqual(2500);
    expect(result.cards.length).toBeGreaterThan(0);
  });

  it("missing flight home → no itinerary is shown as complete", async () => {
    const world = recordedWorld();
    world.routes = {};
    const { result } = await search(world, request());
    expect(result.cards).toHaveLength(0);
    expect(result.status).toBe("empty");
    expect(result.message).toBeTruthy();
  });
});

describe("Eurotrip planner — provider failures and credits", () => {
  it("a provider timeout on one branch does not fail the search", async () => {
    const { result } = await search(recordedWorld(), request(), 6, [{ match: (c) => c.kind === "explore" && c.from === "BCN", code: "timeout" }]);
    expect(result.status).toBe("partial");
    expect(result.cards.length).toBeGreaterThan(0);
    expect(result.cards.every((c) => c.itinerary.stays[0].code !== "BCN")).toBe(true);
    expect(result.diagnostics?.log.some((line) => line.includes("timeout"))).toBe(true);
  });

  it("credit exhaustion stops the search gracefully with a message", async () => {
    const { result, budget } = await search(recordedWorld(), request(), 2);
    expect(budget.used).toBeLessThanOrEqual(2);
    expect(result.status).toBe("empty");
    expect(result.diagnostics?.stoppedReason).toBe("credit_cap");
    expect(result.message).toContain("skončilo dřív");
  });

  it("a blocked global budget (reserve/daily limit) ends the search without throwing", async () => {
    const { result, provider } = await search(recordedWorld(), request(), 6, [{ match: () => true, code: "budget_blocked" }]);
    expect(provider.calls).toHaveLength(1);
    expect(result.status).toBe("empty");
    expect(result.diagnostics?.stoppedReason).toBe("budget_blocked");
  });

  it("the cap is never exceeded even with a wide world", async () => {
    for (const cap of [1, 3, 6, 10]) {
      const { budget } = await search(recordedWorld(), request({ destinations: { min: 3, max: 3 }, nights: { min: 9, max: 14 } }), cap);
      expect(budget.used).toBeLessThanOrEqual(cap);
    }
  });
});

describe("Eurotrip planner — empty onward Explore (live finding 2026-12-04: BGY returned Empty results)", () => {
  it("tries the next beam branch instead of holding credits for flights home that cannot exist", async () => {
    const normal = await search(recordedWorld(), request(), 6);
    const firstBranch = normal.provider.calls.find((c, i) => i > 0 && c.kind === "explore")!.from;
    const world = recordedWorld();
    world.explore[firstBranch] = [];
    const { result, provider, budget } = await search(world, request(), 4);
    const explored = provider.calls.filter((c) => c.kind === "explore").map((c) => c.from);
    expect(explored[1]).toBe(firstBranch);
    expect(explored.length).toBe(3); // origin, empty branch, next branch
    expect(result.diagnostics?.log.some((l) => l.includes("vynechána"))).toBe(false);
    expect(budget.used).toBeLessThanOrEqual(4);
  });
});

