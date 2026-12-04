import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_EXCLUDED_ROUTES } from "@/lib/discovery/routeRelevance";
import type { FlightsResponse } from "@/lib/serpapi/normalize";
import { flightsOneWayToLegs } from "@/lib/serpapi/oneWayNormalize";
import { CreditBudget } from "@/lib/serpapi/budget";
import { JsonFileStore } from "@/lib/storage/jsonFileStore";
import { eurotripPath, eurotripSlug, parseEurotripSlug, ROUTES } from "@/lib/routes";
import { coordinateLookup } from "../geo";
import { eurotripId } from "../identity";
import { buildItinerary } from "../itinerary";
import { matchRefreshedLeg } from "../legRefresh";
import { eurotripHref } from "../presentation";
import { EurotripRepository } from "../repository";
import { runEurotripSearch } from "../search";
import { emptyEurotripState, expiryFor, isEurotripState, isStoredExpired, mergeLegs, upsertItineraries, type EurotripState } from "../store";
import { FixtureEdgeProvider, leg, recordedWorld, TEST_NOW } from "./fixtureProvider";
import flights from "./fixtures/flights-oneway-mxp-prg-synthetic.json";

const lookup = coordinateLookup();
const legs = () => [leg("PRG", "BCN", "2027-03-05", 1290), leg("BCN", "MXP", "2027-03-10", 390), leg("MXP", "PRG", "2027-03-15", 609)];

describe("identity", () => {
  it("depends only on the ordered legs' route and date", () => {
    const a = eurotripId(legs());
    const repriced = legs().map((l) => ({ ...l, priceCzk: l.priceCzk + 100, airline: "Wizz Air" }));
    expect(eurotripId(repriced)).toBe(a);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    const otherDay = legs();
    otherDay[2] = leg("MXP", "PRG", "2027-03-16", 609);
    expect(eurotripId(otherDay)).not.toBe(a);
    const reversed = [leg("PRG", "MXP", "2027-03-05", 1), leg("MXP", "BCN", "2027-03-10", 1), leg("BCN", "PRG", "2027-03-15", 1)];
    expect(eurotripId(reversed)).not.toBe(a);
  });

  it("is stable across a repeated search of the same recorded offers", async () => {
    const run = async () => {
      const budget = new CreditBudget(6);
      const settings = { beamWidth: 2, maxOrigins: 2, minHopKm: 300, minDaysAhead: 2, excludedRoutes: DEFAULT_EXCLUDED_ROUTES };
      const request = { origins: ["PRG"], departureWindow: { from: "2027-03-01", to: "2027-03-31" }, nights: { min: 7, max: 12 }, destinations: 2 as const, returnTo: "same" as const, minNightsPerStop: 2, preferDirect: false };
      return runEurotripSearch(request, { provider: new FixtureEdgeProvider(recordedWorld(), budget), credits: budget, creditCap: 6, settings, now: TEST_NOW });
    };
    const [first, second] = [await run(), await run()];
    expect(second.cards.map((c) => c.itinerary.id)).toEqual(first.cards.map((c) => c.itinerary.id));
  });
});

describe("routes", () => {
  it("builds readable English slugs with the id", () => {
    const it2 = buildItinerary(legs(), lookup);
    expect(ROUTES.eurotrip).toBe("/eurotrip");
    expect(eurotripSlug({ id: it2.id, origin: "PRG", stops: ["BCN", "MXP"] })).toBe(`barcelona-milan-from-prague-${it2.id}`);
    expect(eurotripHref(it2)).toBe(`/eurotrip/barcelona-milan-from-prague-${it2.id}`);
    expect(eurotripPath({ id: "0123abcd", origin: "VIE", stops: ["FCO", "ATH", "LIS"] })).toBe("/eurotrip/rome-athens-lisbon-from-vienna-0123abcd");
  });

  it("parses the id from a slug and rejects anything else", () => {
    expect(parseEurotripSlug("barcelona-milan-from-prague-0123abcd")).toEqual({ id: "0123abcd", route: "barcelona-milan-from-prague" });
    expect(parseEurotripSlug("0123abcd")).toEqual({ id: "0123abcd", route: "" });
    expect(parseEurotripSlug("barcelona-milan")).toBeUndefined();
    expect(parseEurotripSlug("x-0123abcz")).toBeUndefined();
  });
});

describe("store", () => {
  it("expires 72 h after the check or on the departure day, whichever is first", () => {
    const it2 = buildItinerary(legs(), lookup);
    expect(expiryFor(it2, TEST_NOW, 72)).toBe("2026-12-07T10:00:00.000Z");
    expect(expiryFor(it2, new Date("2027-03-04T12:00:00Z"), 72)).toBe("2027-03-05T00:00:00.000Z");
    expect(isStoredExpired({ expiresAt: "2026-12-07T10:00:00.000Z" }, new Date("2026-12-08T00:00:00Z"))).toBe(true);
  });

  it("re-finding the same legs updates prices and keeps a price history", () => {
    const first = upsertItineraries(emptyEurotripState(), [buildItinerary(legs(), lookup)], { now: TEST_NOW, ttlHours: 72, minNightsPerStop: 2 });
    const cheaper = legs().map((l) => (l.to === "MXP" ? { ...l, priceCzk: 350, observedAt: "2026-12-05T03:30:00.000Z" } : l));
    const later = new Date("2026-12-05T10:00:00Z");
    const second = upsertItineraries(first, [buildItinerary(cheaper, lookup)], { now: later, ttlHours: 72, minNightsPerStop: 2 });
    const id = eurotripId(legs());
    expect(Object.keys(second.items)).toEqual([id]);
    const stored = second.items[id];
    expect(stored.createdAt).toBe(TEST_NOW.toISOString());
    expect(stored.lastCheckedAt).toBe(later.toISOString());
    expect(stored.itinerary.legs[1].priceHistory?.map((o) => o.priceCzk)).toEqual([390, 350]);
    expect(stored.itinerary.metrics.flightTotalCzk).toBe(1290 + 350 + 609);
  });

  it("never downgrades a concrete flight to an overview price of the same day", () => {
    const complete = { ...leg("MXP", "PRG", "2027-03-15", 689), completeness: "complete" as const, segments: [{ origin: "MXP", destination: "PRG", departureDateTime: "2027-03-15T10:05:00", arrivalDateTime: "2027-03-15T11:35:00", flightNumber: "U2 3851" }] };
    const merged = mergeLegs([legs()[0], legs()[1], complete], legs());
    expect(merged[2]).toBe(complete);
  });

  it("persists and reads back through the JSON file store", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "tw-eurotrip-"));
    try {
      const file = path.join(dir, "eurotrips.json");
      const repo = new EurotripRepository(new JsonFileStore<EurotripState>(file, emptyEurotripState, isEurotripState), 72);
      const it2 = buildItinerary(legs(), lookup);
      await repo.saveAll([it2], TEST_NOW, 2);
      const fresh = new EurotripRepository(new JsonFileStore<EurotripState>(file, emptyEurotripState, isEurotripState), 72);
      const stored = await fresh.get(it2.id);
      expect(stored?.itinerary.id).toBe(it2.id);
      expect(stored?.itinerary.legs.map((l) => [l.from, l.to, l.date, l.priceCzk, l.originalPrice.currency])).toEqual(legs().map((l) => [l.from, l.to, l.date, l.priceCzk, "CZK"]));
      expect(stored?.itinerary.stays).toEqual(it2.stays);
      expect(JSON.parse(await readFile(file, "utf8")).version).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("leg price refresh matching", () => {
  const options = flightsOneWayToLegs(flights.data as FlightsResponse, { from: "MXP", to: "PRG", date: "2027-03-15", adults: 1, currency: "CZK", now: TEST_NOW });

  it("a price-only leg is resolved to a concrete flight of the same route and day", () => {
    const match = matchRefreshedLeg(leg("MXP", "PRG", "2027-03-15", 609, { airline: undefined, stops: undefined }), options);
    expect(match.status).toBe("resolved");
    expect(match.chosen).toMatchObject({ priceCzk: 689, completeness: "complete", date: "2027-03-15" });
  });

  it("a price-only leg of a named airline is resolved only to that airline", () => {
    expect(matchRefreshedLeg(leg("MXP", "PRG", "2027-03-15", 1400, { airline: "Smartwings" }), options).chosen?.priceCzk).toBe(1490);
    expect(matchRefreshedLeg(leg("MXP", "PRG", "2027-03-15", 400, { airline: "Ryanair" }), options).status).toBe("not-confirmed");
  });

  it("a known flight is confirmed only when the very same flight is found", () => {
    const known = options[1]; // QS 1129
    expect(matchRefreshedLeg({ ...known, priceCzk: 1200 }, options)).toMatchObject({ status: "confirmed", chosen: { priceCzk: 1490 } });
    const gone = { ...known, segments: [{ ...known.segments![0], flightNumber: "QS 9999" }] };
    const result = matchRefreshedLeg(gone, options);
    expect(result.status).toBe("not-confirmed");
    expect(result.chosen).toBeUndefined();
  });
});
