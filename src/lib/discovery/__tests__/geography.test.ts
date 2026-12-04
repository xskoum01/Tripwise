import { describe, expect, it } from "vitest";
import asia from "@/lib/search/__tests__/fixtures/recorded/explore-asia-prg-2w.json";
import northAmerica from "@/lib/search/__tests__/fixtures/recorded/explore-namerica-vie-2w.json";
import { catalogueSnapshot } from "@/lib/search/__tests__/replay";
import { exploreToItineraries, type ExploreResponse } from "@/lib/serpapi/normalize";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { estimateTripTotalCost } from "@/lib/search/tripCost";
import { applyFilters, DEFAULT_FILTERS, groupByDestination, isHighlightWorthy, longHaulHighlights } from "../browse";
import { emptyCatalogue, mergeItineraries } from "../catalogue";
import { isLongHaulOffer, matchesGeo, regionOfOffer } from "../geography";
import type { CatalogueOffer } from "../types";

const NOW = new Date("2026-12-04T09:00:00Z");

/** Long-haul offers built through the real code path (Explore fixture → itinerary → catalogue). */
function longHaulOffers(): CatalogueOffer[] {
  const trips = [
    ...exploreToItineraries(asia as ExploreResponse, "PRG", { currency: "CZK", maxResults: 100, sanity: { now: NOW } }),
    ...exploreToItineraries(northAmerica as ExploreResponse, "VIE", { currency: "CZK", maxResults: 100, sanity: { now: NOW } }),
  ]
    .map(normalizeCurrency)
    .map((trip) => {
      const estimate = estimateTripTotalCost(trip);
      return { ...trip, tripCostEstimate: estimate, totalTripEstimateCzk: estimate.totalEstimateCzk };
    });
  return mergeItineraries(emptyCatalogue(), trips, { now: NOW, source: "scan", ttlHours: 72 }).state.offers;
}

const european = () => catalogueSnapshot().offers;

describe("geographic filter (Evropa / Exotika / Celý svět)", () => {
  it("derives the region from the stored country — old catalogue JSON works unchanged", () => {
    const offers = european();
    expect(offers.length).toBeGreaterThan(50);
    expect(offers.every((o) => !("region" in o))).toBe(true);
    const europe = applyFilters(offers, { ...DEFAULT_FILTERS, region: "europe" }, NOW);
    const all = applyFilters(offers, DEFAULT_FILTERS, NOW);
    expect(all.length).toBe(offers.length);
    expect(europe.length).toBeGreaterThan(0.8 * offers.length);
  });

  it("splits a mixed catalogue; default keeps everything", () => {
    const offers = [...european(), ...longHaulOffers()];
    const europe = applyFilters(offers, { ...DEFAULT_FILTERS, region: "europe" }, NOW);
    const exotic = applyFilters(offers, { ...DEFAULT_FILTERS, region: "exotic" }, NOW);
    expect(applyFilters(offers, DEFAULT_FILTERS, NOW)).toHaveLength(offers.length);
    expect(europe.some((o) => o.destinationCode === "BKK")).toBe(false);
    expect(exotic.some((o) => o.destinationCode === "BKK")).toBe(true);
    expect(exotic.some((o) => o.destinationCode === "PEK")).toBe(true); // unknown airport, known country
    expect(exotic.some((o) => regionOfOffer(o) === "europe")).toBe(false);
    expect(matchesGeo({ destinationCode: "TFS", country: "Španělsko" }, "europe")).toBe(true);
    expect(matchesGeo({ destinationCode: "ZZZ", country: "Neznámo" }, "exotic")).toBe(false);
  });

  it("long-haul offers keep estimates labelled per region", () => {
    const bangkok = longHaulOffers().find((o) => o.destinationCode === "BKK")!;
    expect(bangkok.costEstimate?.notes.join(" ")).toContain("podle regionu (Asie)");
    expect(bangkok.flight.stops).toBe(1);
  });
});

describe("„Za hranice Evropy“ and highlighting", () => {
  it("no long-haul offers → no section (never demo data)", () => {
    expect(longHaulHighlights(european())).toEqual([]);
  });

  it("shows long-haul destinations only, one card each, within the soft budget first", () => {
    const groups = longHaulHighlights([...european(), ...longHaulOffers()]);
    expect(groups.length).toBe(4);
    expect(groups.every((g) => isLongHaulOffer(g.primary))).toBe(true);
    expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
    expect(groups.every((g) => g.primary.nights >= 7)).toBe(true);
  });

  it("an impractically short long-haul stay is never a highlight; one connection does not matter", () => {
    const bangkok = longHaulOffers().find((o) => o.destinationCode === "BKK")!;
    expect(bangkok.flight.direct).toBe(false);
    expect(isHighlightWorthy(bangkok)).toBe(true);
    expect(isHighlightWorthy({ ...bangkok, nights: 4 })).toBe(false);
    const dubai = longHaulOffers().find((o) => o.destinationCode === "DXB")!;
    expect(isHighlightWorthy({ ...dubai, nights: 5 })).toBe(true); // the Gulf: 4+ nights are fine
  });

  it("a far destination's card prefers a long-haul length when it costs about the same", () => {
    const bangkok = longHaulOffers().find((o) => o.destinationCode === "BKK")!;
    const shortCheap = { ...bangkok, id: "short", nights: 5, returnDate: "2027-05-08", priceCzk: bangkok.priceCzk - 200 };
    const [group] = groupByDestination([shortCheap, bangkok]);
    expect(group.primary.id).toBe(bangkok.id);
  });
});
