import { describe, expect, it } from "vitest";
import { DEFAULT_EXCLUDED_ROUTES } from "@/lib/discovery/routeRelevance";
import { CreditBudget } from "@/lib/serpapi/budget";
import { supportedMaxDestinations } from "../defaults";
import { validateJourney } from "../eligibility";
import { coordinateLookup } from "../geo";
import { buildItinerary } from "../itinerary";
import { orderOrigins, planEurotrip, type PlannerSettings } from "../routePlanner";
import { balancedScores } from "../routeScoring";
import { runEurotripSearch } from "../search";
import { styleScore } from "../style";
import type { EurotripLeg, EurotripSearchRequest } from "../types";
import { FixtureEdgeProvider, leg, TEST_NOW, type FixtureData } from "./fixtureProvider";

/**
 * Variable-depth planning (2–6 destinations) on synthetic, deterministic
 * one-way offers — never the network. Each world lists the overview offers
 * (`explore`, incl. flights back to home airports) and price-per-day routes.
 */

const settings: PlannerSettings = { beamWidth: 2, maxOrigins: 2, minHopKm: 300, minDaysAhead: 2, excludedRoutes: DEFAULT_EXCLUDED_ROUTES };

function request(overrides: Partial<EurotripSearchRequest> = {}): EurotripSearchRequest {
  return {
    origins: ["PRG"],
    departureWindow: { from: "2027-03-01", to: "2027-03-07" },
    latestReturn: "2027-03-31",
    nights: { min: 7, max: 14 },
    destinations: { min: 2, max: 4 },
    minNightsPerStop: 2,
    preferDirect: false,
    style: "any",
    ...overrides,
  };
}

/** Branching world: completions are possible at depth 2 (Milan), 3 (Naples) and 4 (Athens). */
function branchingWorld(): FixtureData {
  return {
    explore: {
      PRG: [leg("PRG", "BCN", "2027-03-03", 1000), leg("PRG", "FCO", "2027-03-04", 900)],
      BCN: [leg("BCN", "MXP", "2027-03-06", 400), leg("BCN", "NCE", "2027-03-06", 500), leg("BCN", "PRG", "2027-03-08", 700), leg("BCN", "VIE", "2027-03-08", 300)],
      FCO: [leg("FCO", "ATH", "2027-03-07", 1200), leg("FCO", "PRG", "2027-03-10", 900)],
      MXP: [leg("MXP", "AMS", "2027-03-09", 600), leg("MXP", "NAP", "2027-03-09", 500), leg("MXP", "PRG", "2027-03-11", 600)],
      NCE: [leg("NCE", "LIS", "2027-03-09", 900), leg("NCE", "PRG", "2027-03-11", 800)],
      AMS: [leg("AMS", "CPH", "2027-03-12", 700), leg("AMS", "PRG", "2027-03-13", 800)],
      NAP: [leg("NAP", "ATH", "2027-03-12", 700), leg("NAP", "PRG", "2027-03-13", 900)],
      ATH: [leg("ATH", "PRG", "2027-03-14", 1500)],
      LIS: [leg("LIS", "PRG", "2027-03-14", 1700)],
      CPH: [],
    },
    routes: {
      "CPH-PRG": [leg("CPH", "PRG", "2027-03-15", 900)],
      "ATH-PRG": [leg("ATH", "PRG", "2027-03-15", 1400)],
      "LIS-PRG": [leg("LIS", "PRG", "2027-03-15", 1600)],
      "NAP-PRG": [leg("NAP", "PRG", "2027-03-14", 950)],
    },
  };
}

/** A single chain of six cities, each with a flight home in the price calendar. */
function chainWorld(): FixtureData {
  return {
    explore: {
      PRG: [leg("PRG", "BCN", "2027-03-03", 1000)],
      BCN: [leg("BCN", "MXP", "2027-03-05", 400)],
      MXP: [leg("MXP", "AMS", "2027-03-07", 500)],
      AMS: [leg("AMS", "CPH", "2027-03-09", 500)],
      CPH: [leg("CPH", "ARN", "2027-03-11", 500)],
      ARN: [leg("ARN", "DUB", "2027-03-13", 900)],
    },
    routes: Object.fromEntries(["MXP", "AMS", "CPH", "ARN", "DUB"].map((c) => [`${c}-PRG`, [leg(c, "PRG", "2027-03-16", 900)]])),
  };
}

async function plan(world: FixtureData, req: EurotripSearchRequest, cap: number) {
  const budget = new CreditBudget(cap);
  const provider = new FixtureEdgeProvider(world, budget);
  const outcome = await planEurotrip(req, settings, provider, budget, TEST_NOW);
  return { outcome, provider, budget };
}

async function search(world: FixtureData, req: EurotripSearchRequest, cap: number, provider?: FixtureEdgeProvider) {
  const budget = provider?.budget ?? new CreditBudget(cap);
  const p = provider ?? new FixtureEdgeProvider(world, budget);
  const result = await runEurotripSearch(req, { provider: p, credits: budget, creditCap: cap, settings, now: TEST_NOW });
  return { result, provider: p, budget };
}

const stops = (legs: EurotripLeg[]) => legs.slice(0, -1).map((l) => l.to);
const route = (legs: EurotripLeg[]) => [legs[0].from, ...legs.map((l) => l.to)].join(">");
const depths = (journeys: EurotripLeg[][]) => [...new Set(journeys.map((j) => j.length - 1))].sort();

describe("variable depth — routes end at different depths within one search", () => {
  it("2–4 destinations at the default cap of 6: complete routes with 2, 3 and 4 stops", async () => {
    const { outcome, budget } = await plan(branchingWorld(), request(), 6);
    expect(budget.used).toBeLessThanOrEqual(6);
    expect(depths(outcome.journeys)).toEqual([2, 3, 4]);
    const routes = outcome.journeys.map(route);
    expect(routes).toContain("PRG>BCN>MXP>PRG");
    expect(routes).toContain("PRG>BCN>MXP>NAP>PRG");
    expect(routes).toContain("PRG>BCN>MXP>NAP>ATH>PRG");
  });

  it("the result cards can show routes of different lengths (experience pick by price per destination)", async () => {
    const { result } = await search(branchingWorld(), request(), 6);
    const counts = result.cards.map((c) => c.itinerary.stays.length);
    expect(counts).toContain(2);
    expect(Math.max(...counts)).toBeGreaterThan(2);
    expect(result.cards.find((c) => c.roles.includes("cheapest"))!.itinerary.metrics.flightTotalCzk).toBe(2000);
  });

  it("exact 2, exact 3 and exact 4 destinations (min = max)", async () => {
    for (const n of [2, 3, 4]) {
      const { outcome, budget } = await plan(branchingWorld(), request({ destinations: { min: n, max: n } }), 6);
      expect(budget.used).toBeLessThanOrEqual(6);
      expect(outcome.journeys.length).toBeGreaterThan(0);
      expect(depths(outcome.journeys)).toEqual([n]);
    }
  });

  it("5 destinations within the cap that supports them (7 credits)", async () => {
    expect(supportedMaxDestinations(7)).toBe(5);
    const { outcome, budget } = await plan(chainWorld(), request({ destinations: { min: 2, max: 5 }, nights: { min: 10, max: 20 } }), 7);
    expect(budget.used).toBeLessThanOrEqual(7);
    expect(depths(outcome.journeys)).toContain(5);
  });

  it("6 destinations within the hard maximum of 10 credits, with shorter routes on the way", async () => {
    const { outcome, budget, provider } = await plan(chainWorld(), request({ destinations: { min: 2, max: 6 }, nights: { min: 12, max: 20 } }), 10);
    expect(budget.used).toBeLessThanOrEqual(10);
    expect(provider.calls.filter((c) => c.kind === "explore").map((c) => c.from)).toEqual(["PRG", "BCN", "MXP", "AMS", "CPH", "ARN"]);
    expect(outcome.journeys.map(route)).toContain("PRG>BCN>MXP>AMS>CPH>ARN>DUB>PRG");
    expect(depths(outcome.journeys).length).toBeGreaterThan(1);
  });

  it("the deepest stops do not fit the cap → shorter complete routes, no broken ones", async () => {
    const { outcome, budget } = await plan(chainWorld(), request({ destinations: { min: 2, max: 6 }, nights: { min: 12, max: 20 } }), 6);
    expect(budget.used).toBeLessThanOrEqual(6);
    expect(outcome.journeys.length).toBeGreaterThan(0);
    for (const journey of outcome.journeys) expect(journey[journey.length - 1].to).toBe("PRG");
  });

  it("reuses one overview for both the next stop and the flight home (no extra request for Milan → Prague)", async () => {
    const { outcome, provider } = await plan(branchingWorld(), request({ destinations: { min: 2, max: 3 } }), 6);
    const milan = outcome.journeys.find((j) => route(j) === "PRG>BCN>MXP>PRG");
    expect(milan).toBeDefined();
    expect(milan![2]).toMatchObject({ from: "MXP", to: "PRG", date: "2027-03-11", priceCzk: 600 });
    expect(provider.calls.some((c) => c.kind === "route" && c.from === "MXP")).toBe(false);
  });

  it("ranking does not reward more destinations: a cheaper, shorter route wins at equal quality", async () => {
    const lookup = coordinateLookup();
    const two = buildItinerary([leg("PRG", "BCN", "2027-03-03", 1000), leg("BCN", "MXP", "2027-03-08", 400), leg("MXP", "PRG", "2027-03-13", 600)], lookup);
    const three = buildItinerary([leg("PRG", "BCN", "2027-03-03", 1000), leg("BCN", "MXP", "2027-03-06", 400), leg("MXP", "NAP", "2027-03-09", 2500), leg("NAP", "PRG", "2027-03-13", 2500)], lookup);
    const scores = balancedScores([two, three], { preferDirect: false });
    expect(scores.get(two.id)!).toBeGreaterThan(scores.get(three.id)!);
  });
});

describe("constraints and pruning", () => {
  it("required destination: every route visits it", async () => {
    const { result } = await search(branchingWorld(), request({ requiredDestination: "ATH" }), 6);
    expect(result.cards.length).toBeGreaterThan(0);
    for (const card of result.cards) expect(card.itinerary.stays.map((s) => s.code)).toContain("ATH");
  });

  it("travel style is a soft preference: it shifts the ranking, never filters", async () => {
    expect(styleScore(["PMI", "FAO"], "sea")).toBe(1);
    expect(styleScore(["AMS", "CPH"], "cities")).toBe(1);
    expect(styleScore(["AMS", "PMI"], "mix")).toBe(1);
    expect(styleScore(["AMS", "PMI"], "any")).toBe(0.5);
    const lookup = coordinateLookup();
    const cities = buildItinerary([leg("PRG", "AMS", "2027-03-03", 1000), leg("AMS", "CPH", "2027-03-07", 500), leg("CPH", "PRG", "2027-03-11", 600)], lookup);
    const sea = buildItinerary([leg("PRG", "PMI", "2027-03-03", 1000), leg("PMI", "FAO", "2027-03-07", 500), leg("FAO", "PRG", "2027-03-11", 600)], lookup);
    const gap = (style: "any" | "sea" | "cities") => {
      const s = balancedScores([cities, sea], { preferDirect: false, style });
      return s.get(sea.id)! - s.get(cities.id)!;
    };
    expect(gap("sea")).toBeGreaterThan(gap("any"));
    expect(gap("cities")).toBeLessThan(gap("any"));
    const { result } = await search(branchingWorld(), request({ style: "sea" }), 6);
    expect(result.cards.length).toBeGreaterThan(0);
  });

  it("budget is a strict maximum including the flight home", async () => {
    const exact = await search(branchingWorld(), request({ destinations: { min: 2, max: 3 }, maxFlightBudgetPerPerson: 2000 }), 6);
    expect(exact.result.cards.map((c) => c.itinerary.metrics.flightTotalCzk)).toContain(2000);
    for (const budget of [1999, 2500, 3000]) {
      const { result } = await search(branchingWorld(), request({ maxFlightBudgetPerPerson: budget }), 6);
      for (const card of result.cards) expect(card.itinerary.metrics.flightTotalCzk).toBeLessThanOrEqual(budget);
    }
    const none = await search(branchingWorld(), request({ maxFlightBudgetPerPerson: 1500 }), 6);
    expect(none.result.cards).toHaveLength(0);
  });

  it("the whole trip stays inside the window, the length and the minimum stays", async () => {
    const req = request({ latestReturn: "2027-03-13", nights: { min: 7, max: 10 }, minNightsPerStop: 2 });
    const { outcome } = await plan(branchingWorld(), req, 6);
    expect(outcome.journeys.length).toBeGreaterThan(0);
    for (const journey of outcome.journeys) {
      const itinerary = buildItinerary(journey, coordinateLookup());
      expect(journey[journey.length - 1].date <= "2027-03-13").toBe(true);
      expect(itinerary.metrics.totalNights).toBeGreaterThanOrEqual(7);
      expect(itinerary.metrics.totalNights).toBeLessThanOrEqual(10);
      for (const stay of itinerary.stays) expect(stay.nights).toBeGreaterThanOrEqual(2);
    }
  });

  it("no flight home anywhere → no itinerary is shown as complete", async () => {
    const world = branchingWorld();
    for (const city of Object.keys(world.explore)) world.explore[city] = world.explore[city].filter((l) => l.to !== "PRG");
    world.routes = {};
    const { result } = await search(world, request(), 6);
    expect(result.cards).toHaveLength(0);
    expect(result.status).toBe("empty");
  });

  it("credits run out early → the complete routes found so far are shown, marked as limited", async () => {
    const { result, budget } = await search(branchingWorld(), request(), 3);
    expect(budget.used).toBeLessThanOrEqual(3);
    expect(result.cards.length).toBeGreaterThan(0);
    expect(result.status).toBe("partial");
    expect(result.message).toContain("prověří jen část");
  });
});

describe("airport coverage (deterministic, bounded)", () => {
  it("searches the selected airports in a fixed order and reports the rest", async () => {
    expect(orderOrigins(["BRQ", "KTW", "VIE", "PRG", "PED", "OSR", "BTS"])).toEqual(["PRG", "VIE", "BTS", "KTW", "BRQ", "OSR", "PED"]);
    const req = request({ origins: ["BRQ", "KTW", "VIE", "PRG"], destinations: { min: 2, max: 2 }, departureWindow: { from: "2027-03-01", to: "2027-03-31" } });
    const { result, provider } = await search(branchingWorld(), req, 6);
    expect(provider.calls.filter((c) => c.kind === "explore").slice(0, 2).map((c) => c.from)).toEqual(["PRG", "VIE"]);
    expect(result.coverage).toEqual({ searched: ["PRG", "VIE"], cached: [], skipped: ["KTW", "BRQ"] });
  });

  it("airports whose overview is already cached are covered at no cost", async () => {
    const req = request({ origins: ["PRG", "VIE", "KTW"], destinations: { min: 2, max: 2 }, departureWindow: { from: "2027-03-01", to: "2027-03-31" } });
    const budget = new CreditBudget(6);
    const provider = new FixtureEdgeProvider(branchingWorld(), budget).warmExplore("KTW", "2027-03-01");
    const { result } = await search(branchingWorld(), req, 6, provider);
    expect(result.coverage).toEqual({ searched: ["PRG", "VIE"], cached: ["KTW"], skipped: [] });
    expect(budget.used).toBeLessThanOrEqual(6);
  });

  it("one selected airport → same departure and return; never an unselected airport", async () => {
    const { outcome } = await plan(branchingWorld(), request(), 6);
    for (const journey of outcome.journeys) expect(journey[journey.length - 1].to).toBe("PRG");
    // BCN → VIE was offered, but Vienna was not selected.
    expect(outcome.journeys.some((j) => j[j.length - 1].to === "VIE")).toBe(false);
  });
});

// ── Credit protection on many generated worlds ───────────────────────────────

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const CITIES = ["BCN", "MXP", "AMS", "CPH", "NAP", "ATH", "LIS", "MAD", "OPO", "EDI", "BUD", "VCE", "SPU", "PMI", "MLA", "CDG", "LTN", "OSL", "FAO", "VLC"];
const HOMES = ["PRG", "VIE", "BTS", "KTW", "BRQ"];

function randomWorld(seed: number): FixtureData {
  const r = rng(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
  const date = () => `2027-03-${String(2 + Math.floor(r() * 26)).padStart(2, "0")}`;
  const world: FixtureData = { explore: {}, routes: {} };
  for (const from of [...HOMES, ...CITIES]) {
    const legs: EurotripLeg[] = [];
    const count = Math.floor(r() * 7);
    for (let i = 0; i < count; i++) {
      const to = r() < 0.25 ? pick(HOMES) : pick(CITIES);
      if (to !== from) legs.push(leg(from, to, date(), 300 + Math.floor(r() * 2200), { stops: r() < 0.7 ? 0 : 1 }));
    }
    world.explore[from] = legs;
  }
  for (const city of CITIES) for (const home of HOMES) if (r() < 0.3) world.routes[`${city}-${home}`] = [leg(city, home, date(), 400 + Math.floor(r() * 2000)), leg(city, home, date(), 400 + Math.floor(r() * 2000))];
  return world;
}

describe("credit protection on generated worlds", () => {
  it("never exceeds the cap and returns only valid, complete itineraries", async () => {
    const ranges = [
      { min: 2, max: 2 },
      { min: 2, max: 3 },
      { min: 2, max: 4 },
      { min: 3, max: 4 },
      { min: 2, max: 6 },
    ];
    let completed = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const world = randomWorld(seed);
      for (const cap of [1, 2, 3, 4, 6, 8, 10]) {
        for (const destinations of ranges) {
          const r = rng(seed * 100 + cap);
          const req = request({
            origins: HOMES.filter(() => r() < 0.5).concat("PRG").filter((v, i, a) => a.indexOf(v) === i),
            departureWindow: { from: "2027-03-01", to: "2027-03-20" },
            nights: { min: 6, max: destinations.max * 3 + 2 },
            destinations,
            maxFlightBudgetPerPerson: r() < 0.3 ? 4000 : undefined,
            requiredDestination: r() < 0.2 ? "BCN" : undefined,
          });
          const budget = new CreditBudget(cap);
          const provider = new FixtureEdgeProvider(world, budget);
          const outcome = await planEurotrip(req, settings, provider, budget, TEST_NOW);
          expect(budget.used).toBeLessThanOrEqual(cap);
          const ctx = { request: req, lookup: coordinateLookup(outcome.coordinates), minHopKm: 300, excludedRoutes: DEFAULT_EXCLUDED_ROUTES, minDate: "2026-12-06" };
          for (const journey of outcome.journeys) {
            completed++;
            expect(validateJourney(journey, ctx)).toEqual([]);
            expect(req.origins).toContain(journey[journey.length - 1].to);
            expect(new Set(stops(journey)).size).toBe(journey.length - 1);
            if (req.maxFlightBudgetPerPerson) expect(journey.reduce((s, l) => s + l.priceCzk, 0)).toBeLessThanOrEqual(req.maxFlightBudgetPerPerson);
          }
        }
      }
    }
    expect(completed).toBeGreaterThan(30);
  });
});
