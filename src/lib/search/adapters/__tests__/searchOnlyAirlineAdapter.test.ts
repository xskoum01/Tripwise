import { describe, expect, it } from "vitest";
import { SearchOnlyAirlineAdapter, destinationsForRoute } from "../searchOnlyAirlineAdapter";
import type { TravelSearchRequest } from "../../types";

const base: TravelSearchRequest = {
  wish: "test",
  origins: ["PRG"],
  dateFrom: "2027-02-01",
  dateTo: "2027-02-28",
  minNights: 13,
  maxNights: 15,
  baggage: "cabin",
  avoidEarlyFlights: false,
  directOnly: false,
  weekendOnly: false,
  destinationMode: "any",
  intent: "value",
} as TravelSearchRequest;

const destinations = (r: Awaited<ReturnType<SearchOnlyAirlineAdapter["searchTrips"]>>) => [...new Set(r.results.map((o) => o.destinationAirportCode))];

describe("search-only airline links", () => {
  it("never links unrelated routes for a specific long-haul destination (Srí Lanka → CMB)", async () => {
    const result = await new SearchOnlyAirlineAdapter(true).searchTrips({ ...base, wish: "Srí Lanka na 2 týdny v únoru z Prahy", destinationCodes: ["CMB"] });
    expect(result.results).toEqual([]);
  });

  it("links only the requested airports when a candidate airline serves them", async () => {
    const result = await new SearchOnlyAirlineAdapter(true).searchTrips({ ...base, destinationCodes: ["AGP"] });
    expect(result.results.length).toBeGreaterThan(0);
    expect(destinations(result)).toEqual(["AGP"]);
  });

  it("keeps the broad candidate list for flexible wishes without a destination", async () => {
    const result = await new SearchOnlyAirlineAdapter(true).searchTrips(base);
    expect(destinations(result).length).toBeGreaterThan(1);
  });

  it("intersects a route's own airport list with the requested airports", () => {
    expect(destinationsForRoute({ destinationCodes: ["AGP", "PMI"] }, "any", ["PMI", "CMB"]).map((d) => d.code)).toEqual(["PMI"]);
    expect(destinationsForRoute({ destinationCodes: ["AGP"] }, "any", ["FCO"])).toEqual([]);
  });
});
