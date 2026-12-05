import { describe, expect, it } from "vitest";
import { isRealPricedItinerary } from "@/lib/discovery/eligibility";
import { perPersonAmount } from "@/lib/pricing/providerPrice";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { exploreToItineraries, flightOptions, flightOptionToItinerary, parseBookingOptions, serpLocalTime, type ExploreResponse, type FlightsResponse, type BookingResponse } from "../normalize";
import { decodeGoogleFlightsTfs } from "@/lib/flights/googleFlights";
import booking from "./fixtures/booking-prg-fco.json";
import explore from "./fixtures/explore-prg.json";
import flights from "./fixtures/flights-prg-fco.json";
import returns from "./fixtures/flights-prg-fco-returns.json";

const ctx = { currency: "CZK", outboundDate: "2027-01-15", returnDate: "2027-01-21", adults: 1, googleFlightsUrl: flights.search_metadata.google_flights_url };

describe("Google Travel Explore normalisation", () => {
  const trips = exploreToItineraries(explore as ExploreResponse, "PRG", { currency: "CZK", maxResults: 20 });

  it("maps priced destinations to price-only itineraries without inventing flight details", () => {
    expect(trips.length).toBeGreaterThan(0);
    for (const trip of trips) {
      expect(trip.provider).toBe("serpapi-explore");
      expect(trip.completeness).toBe("price-only");
      expect(trip.outboundSegments).toHaveLength(0);
      expect(trip.inboundSegments).toHaveLength(0);
      expect(trip.departureTime).toBe("");
      expect(trip.availabilityStatus).toBe("indicative");
      expect(trip.nights).toBeGreaterThan(0);
    }
  });

  it("skips unpriced destinations and dedups airports shared by several destinations", () => {
    const keys = trips.map((t) => `${t.destinationAirportCode}|${t.dates.depart}|${t.dates.return}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(trips.every((t) => (t.totalPrice ?? 0) > 0)).toBe(true);
  });

  it("produces real, CZK-priced catalogue candidates with Czech names", () => {
    const trip = normalizeCurrency(trips[0]);
    expect(trip.priceCzk).toBe(trip.totalPrice);
    expect(isRealPricedItinerary(trip)).toBe(true);
    const rome = trips.find((t) => t.destinationAirportCode === "CIA" || t.destinationAirportCode === "FCO");
    if (rome) expect(rome.destination).toBe("Řím");
  });

  it("keeps only public Google links", () => {
    for (const trip of trips) expect(trip.sourceUrl.startsWith("https://www.google.com/travel/")).toBe(true);
  });
});

describe("Google Flights normalisation", () => {
  const options = flightOptions(flights as FlightsResponse);

  it("parses local times, flight numbers and the outbound leg", () => {
    expect(serpLocalTime("2027-01-15 09:25")).toBe("2027-01-15T09:25:00");
    const trip = flightOptionToItinerary(options[0], ctx)!;
    expect(trip.outboundSegments[0].flightNumber).toMatch(/\w+ \d+/);
    expect(trip.departureTime).toMatch(/^\d{2}:\d{2}$/);
  });

  it("never presents an outbound-only option as a complete round trip", () => {
    const trip = flightOptionToItinerary(options[0], ctx)!;
    expect(trip.completeness).toBe("outbound-only");
    expect(trip.inboundSegments).toHaveLength(0);
    expect(trip.returnTime).toBe("");
  });

  it("becomes complete once the return leg (departure_token step) is known", () => {
    const ret = flightOptions(returns as FlightsResponse)[0];
    const trip = flightOptionToItinerary(options[0], ctx, ret)!;
    expect(trip.completeness).toBe("complete");
    expect(trip.inboundSegments.length).toBeGreaterThan(0);
    expect(trip.inboundSegments[0].origin).toBe("FCO");
  });

  it("keeps prices per person for several adults", () => {
    const trip = flightOptionToItinerary(options[0], { ...ctx, adults: 2 })!;
    expect(trip.totalPrice).toBe(Math.round((options[0].price ?? 0) / 2));
    expect(trip.originalPrice).toMatchObject({ amount: options[0].price, passengers: 2 });
    expect(perPersonAmount(trip.originalPrice)).toBe((options[0].price ?? 0) / 2);
  });

  it("keeps Google's own link for the trip, in Czech and with the queried passenger count", () => {
    const own = new URL(flights.search_metadata.google_flights_url).searchParams.get("tfs");
    const one = new URL(flightOptionToItinerary(options[0], ctx)!.sourceUrl);
    expect(one.pathname).toBe("/travel/flights");
    expect(one.searchParams.get("tfs")).toBe(own);
    expect(one.searchParams.get("hl")).toBe("cs");
    expect(one.searchParams.get("curr")).toBe("CZK");
    const two = new URL(flightOptionToItinerary(options[0], { ...ctx, adults: 2 })!.sourceUrl);
    expect(decodeGoogleFlightsTfs(two.searchParams.get("tfs")!)?.adults).toBe(2);
  });

  it("builds a pre-filled search when Google's link is missing", () => {
    const url = new URL(flightOptionToItinerary(options[0], { ...ctx, googleFlightsUrl: undefined })!.sourceUrl);
    expect(url.pathname).toBe("/travel/flights/search");
    expect(decodeGoogleFlightsTfs(url.searchParams.get("tfs")!)).toEqual({
      tripType: "round-trip",
      legs: [
        { date: "2027-01-15", from: "PRG", to: "FCO" },
        { date: "2027-01-21", from: "FCO", to: "PRG" },
      ],
      adults: 1,
    });
  });
});

describe("Booking options", () => {
  it("parses Google redirect forms and ranks the airline first", () => {
    const choices = parseBookingOptions(booking as BookingResponse);
    expect(choices.length).toBeGreaterThan(0);
    expect(choices[0].isAirline).toBe(true);
    expect(choices[0].method).toBe("POST");
    expect(choices[0].fields).toContainEqual(["u", "TEST_TOKEN"]);
  });

  it("drops options without a valid Google redirect (missing booking links)", () => {
    const choices = parseBookingOptions({ booking_options: [{ together: { book_with: "Evil", booking_request: { url: "https://evil.example.com/x", post_data: "a=1" } } }, { together: { book_with: "NoLink" } }] });
    expect(choices).toHaveLength(0);
  });
});
