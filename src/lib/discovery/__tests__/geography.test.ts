import { describe, expect, it } from "vitest";
import asia from "@/lib/search/__tests__/fixtures/recorded/explore-asia-prg-2w.json";
import northAmerica from "@/lib/search/__tests__/fixtures/recorded/explore-namerica-vie-2w.json";
import { catalogueSnapshot } from "@/lib/search/__tests__/replay";
import { exploreToItineraries, type ExploreResponse } from "@/lib/serpapi/normalize";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { estimateTripTotalCost } from "@/lib/search/tripCost";
import { applyFilters, CATEGORY_OPTIONS, DEFAULT_FILTERS, groupByDestination, isHighlightWorthy } from "../browse";
import { emptyCatalogue, mergeItineraries } from "../catalogue";
import { GEO_OPTIONS, isExoticOffer, isLongHaulOffer, matchesGeo, regionOfOffer } from "../geography";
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

describe("geographic filter (Celý svět / Evropa / Asie)", () => {
  it("offers exactly Celý svět, Evropa, Asie — Exotika is a category, not a region", () => {
    expect(GEO_OPTIONS.map(([, label]) => label)).toEqual(["Celý svět", "Evropa", "Asie"]);
  });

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
    const asia = applyFilters(offers, { ...DEFAULT_FILTERS, region: "asia" }, NOW);
    expect(applyFilters(offers, DEFAULT_FILTERS, NOW)).toHaveLength(offers.length);
    expect(europe.some((o) => o.destinationCode === "BKK")).toBe(false);
    expect(asia.some((o) => o.destinationCode === "BKK")).toBe(true);
    expect(asia.some((o) => o.destinationCode === "PEK")).toBe(true); // unknown airport, known country
    expect(asia.some((o) => o.destinationCode === "JFK")).toBe(false); // North America is exotic, not Asia
    expect(asia.some((o) => regionOfOffer(o) === "europe")).toBe(false);
    expect(matchesGeo({ destinationCode: "TFS", country: "Španělsko" }, "europe")).toBe(true);
    expect(matchesGeo({ destinationCode: "DXB", country: "Spojené arabské emiráty" }, "asia")).toBe(true); // Middle East is in Asia
    expect(matchesGeo({ destinationCode: "ZZZ", country: "Neznámo" }, "asia")).toBe(false);
  });

  it("long-haul offers keep estimates labelled per region", () => {
    const bangkok = longHaulOffers().find((o) => o.destinationCode === "BKK")!;
    expect(bangkok.costEstimate?.notes.join(" ")).toContain("podle regionu (Asie)");
    expect(bangkok.flight.stops).toBe(1);
  });
});

describe("„Exotika“ category in the catalogue", () => {
  const exotic = { ...DEFAULT_FILTERS, category: "exotic" as const };

  it("sits right after „Za teplem“", () => {
    const labels = CATEGORY_OPTIONS.map(([, label]) => label);
    expect(labels).toEqual(["Všechny výlety", "K moři", "Města", "Na víkend", "Za teplem", "Exotika", "Letenky do 2 000 Kč", "Last minute"]);
  });

  it("„Všechny výlety“ keeps European and exotic trips; „Exotika“ holds every long-haul offer and nothing European", () => {
    const longHaul = longHaulOffers();
    const offers = [...european(), ...longHaul];
    const all = applyFilters(offers, DEFAULT_FILTERS, NOW);
    expect(all.some((o) => regionOfOffer(o) === "europe")).toBe(true);
    expect(longHaul.every((o) => all.includes(o))).toBe(true);
    const shown = applyFilters(offers, exotic, NOW);
    expect(shown.every(isExoticOffer)).toBe(true);
    expect(longHaul.filter(isLongHaulOffer).every((o) => shown.includes(o))).toBe(true);
    expect(isExoticOffer({ destinationCode: "ZZZ", country: "Neznámo" })).toBe(false);
  });

  it("combines with the region and the other filters", () => {
    const offers = [...european(), ...longHaulOffers()];
    expect(applyFilters(offers, { ...exotic, region: "europe" }, NOW)).toEqual([]);
    const exoticAsia = applyFilters(offers, { ...exotic, region: "asia" }, NOW);
    expect(exoticAsia.length).toBeGreaterThan(0);
    expect(exoticAsia.every((o) => matchesGeo(o, "asia") && isExoticOffer(o))).toBe(true);
    const fromVie = applyFilters(offers, { ...exotic, airport: "VIE", duration: "long" }, NOW);
    expect(fromVie.length).toBeGreaterThan(0);
    expect(fromVie.every((o) => o.origin === "VIE" && o.nights >= 6 && isExoticOffer(o))).toBe(true);
    const month = offers.find(isExoticOffer)!.departDate.slice(0, 7);
    expect(applyFilters(offers, { ...exotic, period: month }, NOW).every((o) => o.departDate.startsWith(month))).toBe(true);
    const cheapest = Math.min(...offers.filter(isExoticOffer).map((o) => o.totalTripEstimateCzk ?? Infinity));
    const budget = cheapest <= 15000 ? "t15000" : "f3000";
    expect(applyFilters(offers, { ...exotic, budget }, NOW).every((o) => isExoticOffer(o) && (budget === "f3000" ? o.priceCzk <= 3000 : (o.totalTripEstimateCzk ?? Infinity) <= 15000))).toBe(true);
  });
});

describe("long-haul highlighting", () => {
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
