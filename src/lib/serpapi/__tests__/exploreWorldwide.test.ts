import { describe, expect, it } from "vitest";
import { isRealPricedItinerary } from "@/lib/discovery/eligibility";
import { SerpApiExploreAdapter } from "@/lib/search/adapters/serpapiExploreAdapter";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import asia from "@/lib/search/__tests__/fixtures/recorded/explore-asia-prg-2w.json";
import northAmerica from "@/lib/search/__tests__/fixtures/recorded/explore-namerica-vie-2w.json";
import world from "@/lib/search/__tests__/fixtures/recorded/explore-world-prg-2w.json";
import { exploreAreaFor, exploreRegionAreas } from "../exploreAreas";
import { filterImplausibleExplore } from "../exploreSanity";
import { exploreToItineraries, type ExploreResponse } from "../normalize";
import { makeClient, mockFetch } from "./helpers";

const NOW = new Date("2026-12-04T09:00:00Z");
const sanity = { now: NOW };

describe("Explore region responses (probes 2026-12-04)", () => {
  it("Asia from Prague: real long-haul fares kept, today-departures and absurd prices dropped", () => {
    const trips = exploreToItineraries(asia as ExploreResponse, "PRG", { currency: "CZK", maxResults: 100, sanity });
    const byCode = new Map(trips.map((t) => [t.destinationAirportCode, t]));
    expect(byCode.get("BKK")?.totalPrice).toBe(12410);
    expect(byCode.get("DXB")?.totalPrice).toBe(5937);
    expect(byCode.get("DPS")?.destination).toBe("Bali");
    expect(byCode.get("HKT")?.destination).toBe("Phuket");
    for (const junk of ["MFM", "SVX", "OVB", "UDR", "COK", "SUB", "DJJ"]) expect(byCode.has(junk)).toBe(false);
    expect(trips.every((t) => t.dates.depart >= "2026-12-06")).toBe(true);
    expect(byCode.get("BKK")?.stops).toBe(1);
    expect(byCode.get("BKK")?.flightDurationMinutes).toBe(965);
    // Explore prices stay indicative, price-only.
    expect(trips.every((t) => t.completeness === "price-only" && t.availabilityStatus === "indicative")).toBe(true);
  });

  it("unknown valid destinations stay usable with the provider's city and a Czech country", () => {
    const trips = exploreToItineraries(asia as ExploreResponse, "PRG", { currency: "CZK", maxResults: 100, sanity });
    const peking = trips.find((t) => t.destinationAirportCode === "PEK");
    expect(peking).toMatchObject({ destination: "Peking", country: "Čína" });
    expect(isRealPricedItinerary({ ...peking!, priceCzk: peking!.totalPrice })).toBe(true);
  });

  it("North America from Vienna: one entry for MIA (Miami + Fort Lauderdale), Caribbean kept", () => {
    const trips = exploreToItineraries(northAmerica as ExploreResponse, "VIE", { currency: "CZK", maxResults: 100, sanity });
    const miami = trips.filter((t) => t.destinationAirportCode === "MIA");
    expect(miami).toHaveLength(1);
    expect(miami[0].destination).toBe("Miami");
    const codes = trips.map((t) => t.destinationAirportCode);
    expect(codes).toEqual(expect.arrayContaining(["CUN", "PUJ", "JFK", "BOS", "YYZ"]));
    for (const junk of ["SLU", "GND", "OME", "LIH", "ITO", "PVR", "STL"]) expect(codes).not.toContain(junk);
  });

  it("without `now` only the price rule applies (pure, deterministic)", () => {
    const res = filterImplausibleExplore((asia as ExploreResponse).destinations ?? []);
    expect(res.dropped.tooSoon).toBe(0);
    expect(res.dropped.implausiblePrice).toBeGreaterThanOrEqual(2); // Macao 105 767, Yekaterinburg 128 450
    const withNow = filterImplausibleExplore((asia as ExploreResponse).destinations ?? [], { now: NOW });
    expect(withNow.dropped.tooSoon).toBe(7);
  });

  it("small responses are judged by the absolute cap only (no median from < 5 prices)", () => {
    const items = [{ flight_price: 1000 }, { flight_price: 9000 }, { flight_price: 70000 }];
    expect(filterImplausibleExplore(items).kept.map((i) => i.flight_price)).toEqual([1000, 9000]);
  });

  it("Explore without an area surfaces no long-haul destination (verified, so 'world' ≠ long-haul)", () => {
    const trips = exploreToItineraries(world as ExploreResponse, "PRG", { currency: "CZK", maxResults: 100, sanity });
    expect(trips.length).toBeGreaterThan(5);
    expect(trips.some((t) => ["BKK", "JFK", "DXB"].includes(t.destinationAirportCode))).toBe(false);
  });
});

describe("Explore area per scope", () => {
  it("maps scopes to verified areas by default; env can switch to an unverified kgmid", () => {
    expect(exploreAreaFor(undefined)).toBe("/m/02j9z");
    expect(exploreAreaFor("europe")).toBe("/m/02j9z");
    expect(exploreAreaFor("world")).toBeUndefined();
    expect(exploreAreaFor("asia", {})).toBe("/m/0j0k");
    expect(exploreAreaFor("middle-east", {})).toBe("/m/0j0k");
    expect(exploreAreaFor("north-america", {})).toBe("/m/059g4");
    expect(exploreAreaFor("caribbean", {})).toBe("/m/059g4");
    expect(exploreAreaFor("caribbean", { EXPLORE_REGION_AREAS: "caribbean=/m/0261m, bogus=/m/x, asia=not-a-kgmid" })).toBe("/m/0261m");
    const areas = exploreRegionAreas({});
    expect(areas.asia.verified && areas["north-america"].verified).toBe(true);
    expect(areas.africa.verified || areas.oceania.verified).toBe(false);
  });

  it("the adapter sends the region area id", async () => {
    const { impl, calls } = mockFetch([{ body: asia }]);
    const { client, config } = makeClient(impl);
    const adapter = new SerpApiExploreAdapter(client, config, () => NOW);
    const request = { ...parseTravelWish("Asie z Prahy"), creditBudget: undefined };
    const result = await adapter.searchTrips(request);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("arrival_area_id=%2Fm%2F0j0k");
    expect(calls[0].url).toContain("travel_duration=3");
    expect(calls[0].url).not.toContain("max_price");
    expect(result.results.some((t) => t.destinationAirportCode === "MFM")).toBe(false);
  });
});
