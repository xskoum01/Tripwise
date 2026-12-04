import { describe, expect, it } from "vitest";
import type { CatalogueOffer } from "../types";
import { groupByDestination, pickFeatured } from "../browse";
import { getDiscoveryConfig } from "../config";
import { offerMatchesRequest } from "../reuse";
import { DEFAULT_EXCLUDED_ROUTES, isExcludedDiscoveryRoute, parseExcludedRoutes, withRelevantRoutes } from "../routeRelevance";

const NOW = new Date("2026-12-04T12:00:00Z");

function offer(origin: string, destinationCode: string, city: string, country: string, priceCzk: number, patch: Partial<CatalogueOffer> = {}): CatalogueOffer {
  return {
    id: `${origin}-${destinationCode}-${priceCzk}`.toLowerCase(),
    origin,
    originCity: origin,
    destinationCode,
    city,
    country,
    categories: ["city"],
    departDate: "2027-01-16",
    returnDate: "2027-01-19",
    nights: 3,
    priceCzk,
    flight: { airline: "Test Air", direct: true, outbound: [], inbound: [], departureTime: "", returnTime: "", completeness: "price-only" },
    source: { provider: "serpapi-explore", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "cached", url: "", linkType: "search", warnings: [] },
    discoveredVia: ["scan"],
    firstSeenAt: "2026-12-03T00:00:00Z",
    lastCheckedAt: "2026-12-03T00:00:00Z",
    expiresAt: "2026-12-10T00:00:00Z",
    priceHistory: [],
    ...patch,
  } as CatalogueOffer;
}

// The reported noise plus routes that must stay eligible.
const CATALOGUE = [
  offer("PRG", "VIE", "Vídeň", "Rakousko", 3692),
  offer("VIE", "PRG", "Praha", "Česko", 3651),
  offer("PRG", "BRQ", "Brno", "Česko", 2100),
  offer("BRQ", "PRG", "Praha", "Česko", 2300),
  offer("KTW", "VIE", "Vídeň", "Rakousko", 2900),
  offer("PRG", "KSC", "Košice", "Slovensko", 1800),
  offer("VIE", "VCE", "Benátky", "Itálie", 1500),
  offer("VIE", "FCO", "Řím", "Itálie", 2100),
  offer("PED", "ALC", "Alicante", "Španělsko", 2600, { categories: ["sea"] }),
  offer("VIE", "BUD", "Budapešť", "Maďarsko", 1900),
  offer("PRG", "XYZ", "Neznámé město", "Neznámá země", 2500),
];

const routes = (offers: CatalogueOffer[]) => offers.map((o) => `${o.origin}-${o.destinationCode}`);

describe("discovery route relevance", () => {
  const relevant = withRelevantRoutes(CATALOGUE, DEFAULT_EXCLUDED_ROUTES);

  it("hides the listed regional routes in both directions", () => {
    expect(routes(relevant)).not.toContain("PRG-VIE");
    expect(routes(relevant)).not.toContain("VIE-PRG");
    expect(routes(relevant)).not.toContain("PRG-BRQ");
    expect(routes(relevant)).not.toContain("BRQ-PRG");
  });

  it("keeps other short, regional and unknown routes", () => {
    for (const route of ["PRG-KSC", "VIE-VCE", "VIE-FCO", "PED-ALC", "VIE-BUD", "PRG-XYZ"]) expect(routes(relevant)).toContain(route);
  });

  it("is a pair rule, not a destination blacklist: Vienna stays reachable from Katowice", () => {
    const vienna = groupByDestination(relevant).find((g) => g.key === "Vídeň|Rakousko");
    expect(vienna?.primary.origin).toBe("KTW");
    expect([vienna!.primary, ...vienna!.others].map((o) => o.origin)).toEqual(["KTW"]);
  });

  it("filters before grouping, so an excluded route never represents a destination", () => {
    // Without the policy PRG → VIE is one of Vienna's dates.
    const before = groupByDestination(CATALOGUE, { priceFirst: true }).find((g) => g.key === "Vídeň|Rakousko");
    expect([before!.primary, ...before!.others].map((o) => o.origin).sort()).toEqual(["KTW", "PRG"]);
    const after = groupByDestination(relevant, { priceFirst: true }).find((g) => g.key === "Vídeň|Rakousko");
    expect(after!.others).toHaveLength(0);
  });

  it("never feeds excluded routes into featured picks", () => {
    const picks = pickFeatured(relevant, NOW, () => true);
    for (const pick of picks) expect(isExcludedDiscoveryRoute(pick.offer.origin, pick.offer.destinationCode, DEFAULT_EXCLUDED_ROUTES)).toBe(false);
  });

  it("leaves the input untouched (stored offers are not deleted)", () => {
    expect(CATALOGUE).toHaveLength(11);
    expect(withRelevantRoutes(CATALOGUE, [])).toBe(CATALOGUE);
  });

  it("does not affect an explicit PRG → VIE search over the catalogue", () => {
    const prgVie = { ...CATALOGUE[0], lastCheckedAt: NOW.toISOString() };
    const request = { origins: ["PRG"], destinationCodes: ["VIE"], dateFrom: "2027-01-10", dateTo: "2027-01-31", minNights: 1, maxNights: 5 } as unknown as Parameters<typeof offerMatchesRequest>[1];
    // The search path matches catalogue offers directly, without the discovery policy.
    expect(offerMatchesRequest(prgVie, request, NOW)).toBe(true);
  });
});

describe("route policy configuration", () => {
  it("defaults to PRG–VIE and PRG–BRQ", () => {
    expect(getDiscoveryConfig({} as NodeJS.ProcessEnv).excludedRoutes).toEqual([
      ["PRG", "VIE"],
      ["PRG", "BRQ"],
    ]);
  });

  it("can be changed or switched off by environment", () => {
    expect(parseExcludedRoutes("vie-bts, PRG-PRG, bad, KTW-KRK")).toEqual([
      ["VIE", "BTS"],
      ["KTW", "KRK"],
    ]);
    expect(parseExcludedRoutes("none")).toEqual([]);
    expect(withRelevantRoutes(CATALOGUE, parseExcludedRoutes("none"))).toHaveLength(CATALOGUE.length);
  });
});

describe("free discovery scan airports", () => {
  it("covers every home-region airport by default, at most two per group", () => {
    const groups = getDiscoveryConfig({} as NodeJS.ProcessEnv).originGroups;
    expect(groups.flat().sort()).toEqual(["BRQ", "BTS", "KTW", "OSR", "PED", "PRG", "VIE"]);
    expect(groups.every((group) => group.length <= 2)).toBe(true);
  });

  it("an explicit DISCOVERY_ORIGIN_GROUPS still wins", () => {
    expect(getDiscoveryConfig({ DISCOVERY_ORIGIN_GROUPS: "PRG+VIE" } as unknown as NodeJS.ProcessEnv).originGroups).toEqual([["PRG", "VIE"]]);
  });
});
