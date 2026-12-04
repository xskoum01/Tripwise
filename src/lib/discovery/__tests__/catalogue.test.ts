import { describe, expect, it } from "vitest";
import { exploreToItineraries, flightOptions, flightOptionToItinerary, type ExploreResponse, type FlightsResponse } from "@/lib/serpapi/normalize";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import explore from "@/lib/serpapi/__tests__/fixtures/explore-prg.json";
import flights from "@/lib/serpapi/__tests__/fixtures/flights-prg-fco.json";
import returns from "@/lib/serpapi/__tests__/fixtures/flights-prg-fco-returns.json";
import { emptyCatalogue, mergeItineraries } from "../catalogue";
import { itineraryFromOffer, offerMatchesRequest } from "../reuse";

const now = new Date("2026-12-03T12:00:00Z");
const opts = { now, source: "scan" as const, ttlHours: 72 };
const exploreTrips = exploreToItineraries(explore as ExploreResponse, "PRG", { currency: "CZK", maxResults: 20 }).map(normalizeCurrency);

describe("catalogue with SerpApi offers", () => {
  it("stores Explore offers with provider, original price, source timestamp and public links", () => {
    const { state, added } = mergeItineraries(emptyCatalogue(), exploreTrips, opts);
    expect(added).toBe(exploreTrips.length);
    const offer = state.offers[0];
    expect(offer.source.provider).toBe("serpapi-explore");
    expect(offer.originalPrice?.currency).toBe("CZK");
    expect(offer.source.sourceDataAt).toBeTruthy();
    expect(offer.source.links?.googleExplore).toMatch(/^https:\/\/www\.google\.com\/travel\//);
    expect(offer.flight.completeness).toBe("price-only");
  });

  it("deduplicates repeated offers and records price observations", () => {
    const first = mergeItineraries(emptyCatalogue(), exploreTrips, opts).state;
    const cheaper = exploreTrips.map((t) => ({ ...t, priceCzk: (t.priceCzk ?? 0) - 100 }));
    const second = mergeItineraries(first, cheaper, { ...opts, now: new Date(now.getTime() + 3600000) });
    expect(second.added).toBe(0);
    expect(second.updated).toBe(exploreTrips.length);
    expect(second.state.offers[0].priceHistory).toHaveLength(2);
  });

  it("never inserts demo or sandbox prices", () => {
    const demo = { ...exploreTrips[0], provider: "mock" as const, availabilityStatus: "mock" as const };
    const sandbox = { ...exploreTrips[1], isSandbox: true };
    expect(mergeItineraries(emptyCatalogue(), [demo, sandbox], opts).added).toBe(0);
  });

  it("keeps complete Google Flights details when a price-only Explore observation arrives later", () => {
    const options = flightOptions(flights as FlightsResponse);
    const ret = flightOptions(returns as FlightsResponse)[0];
    const ctx = { currency: "CZK", outboundDate: "2027-01-15", returnDate: "2027-01-21", adults: 1 };
    const complete = normalizeCurrency(flightOptionToItinerary(options[0], ctx, ret)!);
    const state = mergeItineraries(emptyCatalogue(), [complete], opts).state;
    const priceOnly = { ...complete, completeness: "price-only" as const, outboundSegments: [], inboundSegments: [], segments: [], provider: "serpapi-explore" as const };
    const merged = mergeItineraries(state, [priceOnly], { ...opts, now: new Date(now.getTime() + 60000) }).state;
    expect(merged.offers[0].flight.completeness).toBe("complete");
    expect(merged.offers[0].flight.inbound.length).toBeGreaterThan(0);
  });

  it("upgrades a price-only Explore copy when Google Flights spells the airlines differently", () => {
    const options = flightOptions(flights as FlightsResponse);
    const ret = flightOptions(returns as FlightsResponse)[0];
    const ctx = { currency: "CZK", outboundDate: "2027-01-15", returnDate: "2027-01-21", adults: 1 };
    const complete = { ...normalizeCurrency(flightOptionToItinerary(options[0], ctx, ret)!), airline: "Eurowings + Vueling" };
    const priceOnly = { ...complete, airline: "Eurowings and Vueling", completeness: "price-only" as const, outboundSegments: [], inboundSegments: [], segments: [], provider: "serpapi-explore" as const };
    const state = mergeItineraries(emptyCatalogue(), [priceOnly], opts).state;
    const merged = mergeItineraries(state, [complete], { ...opts, now: new Date(now.getTime() + 60000) });
    expect(merged.added).toBe(0);
    expect(merged.state.offers).toHaveLength(1);
    expect(merged.state.offers[0].id).toBe(state.offers[0].id);
    expect(merged.state.offers[0].flight.completeness).toBe("complete");
    // A different airline set on the same dates stays its own offer.
    expect(mergeItineraries(merged.state, [{ ...complete, airline: "Lufthansa" }], opts).added).toBe(1);
  });

  it("reuses fresh offers that satisfy a request and converts them back to itineraries", () => {
    const state = mergeItineraries(emptyCatalogue(), exploreTrips, opts).state;
    const request = { ...parseTravelWish("", { origins: ["PRG"] }), minNights: 1, maxNights: 14, maxBudget: undefined };
    const matches = state.offers.filter((o) => offerMatchesRequest(o, request, now));
    expect(matches.length).toBe(state.offers.length);
    const trip = itineraryFromOffer(matches[0]);
    expect(trip.completeness).toBe("price-only");
    expect(trip.priceCzk).toBe(matches[0].priceCzk);
    // stale offers are not reused
    const later = new Date(now.getTime() + 40 * 3600000);
    expect(state.offers.filter((o) => offerMatchesRequest(o, request, later))).toHaveLength(0);
  });
});

describe("dates for one destination (trip detail)", () => {
  it("lists one row per departure airport + dates, cheapest wins, current date always kept, sorted by date", async () => {
    const { datesForDestination } = await import("../browse");
    const state = mergeItineraries(emptyCatalogue(), exploreTrips, opts).state;
    const base = state.offers[0];
    const sameCityLater = { ...base, id: "later", departDate: "2099-01-10", returnDate: "2099-01-14", priceCzk: base.priceCzk + 500 };
    const duplicateCheaper = { ...base, id: "dup-cheaper", priceCzk: base.priceCzk - 100 };
    const otherCity = { ...base, id: "other", city: "Jinde" };
    const rows = datesForDestination([sameCityLater, duplicateCheaper, otherCity], base);
    expect(rows.map((r) => r.id)).toEqual([base.id, "later"]);
    const rowsFromOther = datesForDestination([base, sameCityLater, otherCity], duplicateCheaper);
    expect(rowsFromOther[0].id).toBe("dup-cheaper");
  });
});

describe("catalogue reuse in search", () => {
  it("keeps the real check time so reused offers are not shown as checked just now", () => {
    const state = mergeItineraries(emptyCatalogue(), exploreTrips, opts).state;
    const trip = itineraryFromOffer(state.offers[0]);
    expect(trip.checkedAt).toBe(state.offers[0].lastCheckedAt);
  });
});

describe("catalogue freshness is never faked by catalogue-served searches (QA finding 2026-12-04)", () => {
  it("an offer served from the catalogue and stored again keeps its check time, expiry and price history", () => {
    const first = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 3), opts).state;
    const later = new Date(now.getTime() + 13 * 3600000);
    const echoed = first.offers.map(itineraryFromOffer);
    const { state } = mergeItineraries(first, echoed, { now: later, source: "search", ttlHours: 72 });
    for (const offer of state.offers) {
      const before = first.offers.find((o) => o.id === offer.id)!;
      expect(offer.lastCheckedAt).toBe(before.lastCheckedAt);
      expect(offer.expiresAt).toBe(before.expiresAt);
      expect(offer.priceHistory).toEqual(before.priceHistory);
      expect(offer.discoveredVia).toEqual(expect.arrayContaining(["scan", "search"]));
    }
  });

  it("an older copy never overwrites a newer price", () => {
    const old = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 1), opts).state;
    const staleCopy = itineraryFromOffer(old.offers[0]);
    const newer = mergeItineraries(old, [{ ...exploreTrips[0], priceCzk: (exploreTrips[0].priceCzk ?? 0) + 500 }], { ...opts, now: new Date(now.getTime() + 3600000) }).state;
    const { state } = mergeItineraries(newer, [staleCopy], { now: new Date(now.getTime() + 7200000), source: "search", ttlHours: 72 });
    expect(state.offers[0].priceCzk).toBe(newer.offers[0].priceCzk);
    expect(state.offers[0].lastCheckedAt).toBe(newer.offers[0].lastCheckedAt);
  });

  it("a genuinely new observation still refreshes the offer", () => {
    const first = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 1), opts).state;
    const later = new Date(now.getTime() + 13 * 3600000);
    // A new provider answer has a new processed_at.
    const fresh = { ...exploreTrips[0], sourceDataAt: new Date(later.getTime() - 5000).toISOString() };
    const { state } = mergeItineraries(first, [fresh], { ...opts, now: later });
    expect(state.offers[0].lastCheckedAt).toBe(fresh.sourceDataAt);
  });
});

describe("observation provenance (Intelligence phase 3)", () => {
  // The recorded Explore answer was processed at 2026-12-03T15:08:42Z; the scan runs a few seconds later.
  const opts = { now: new Date("2026-12-03T15:08:50Z"), source: "scan" as const, ttlHours: 72 };
  it("a provider answer re-served from the SerpApi cache is not a new check (freshness, expiry, history unchanged)", () => {
    // Real catalogue 2026-12-04: 91 of 94 SerpApi offers had lastCheckedAt ~4 h after the provider's processed_at.
    const first = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 3), opts).state;
    const fourHoursLater = new Date(Date.parse(first.offers[0].lastCheckedAt) + 4 * 3600000);
    const { state } = mergeItineraries(first, exploreTrips.slice(0, 3), { now: fourHoursLater, source: "search", ttlHours: 72 });
    for (const offer of state.offers) {
      const before = first.offers.find((o) => o.id === offer.id)!;
      expect(offer.lastCheckedAt).toBe(before.lastCheckedAt);
      expect(offer.expiresAt).toBe(before.expiresAt);
      expect(offer.priceHistory).toEqual(before.priceHistory);
    }
  });

  it("the observation time is the provider's processed_at, never later than now", () => {
    const state = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 1), opts).state;
    expect(state.offers[0].lastCheckedAt).toBe(exploreTrips[0].sourceDataAt);
    const noTime = mergeItineraries(emptyCatalogue(), [{ ...exploreTrips[0], sourceDataAt: undefined }], opts).state;
    expect(noTime.offers[0].lastCheckedAt).toBe(opts.now.toISOString());
    const future = mergeItineraries(emptyCatalogue(), [{ ...exploreTrips[0], sourceDataAt: new Date(opts.now.getTime() + 60000).toISOString() }], opts).state;
    expect(future.offers[0].lastCheckedAt).toBe(opts.now.toISOString());
  });

  it("each observation records its provider and itinerary completeness", () => {
    const state = mergeItineraries(emptyCatalogue(), exploreTrips.slice(0, 1), opts).state;
    expect(state.offers[0].priceHistory[0]).toMatchObject({ provider: "serpapi-explore", completeness: "price-only", source: "scan" });
  });
});
