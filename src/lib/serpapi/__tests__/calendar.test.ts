import { describe, expect, it } from "vitest";
import { CreditBudget } from "../budget";
import { decodeGoogleFlightsTfs } from "@/lib/flights/googleFlights";
import { calendarParams, calendarToItineraries, searchCalendar } from "../calendar";
import dbv from "@/lib/search/__tests__/fixtures/recorded/calendar-VIE-DBV-7.json";
import { makeClient, mockFetch, TEST_KEY } from "./helpers";

describe("Google Flights Calendar — parameters", () => {
  it("maps a round-trip query with a fixed length", () => {
    expect(calendarParams({ origin: "VIE", destination: "DBV", from: "2027-06-01", to: "2027-06-30", nights: 7, directOnly: true })).toEqual({
      engine: "google_flights_calendar",
      departure_id: "VIE",
      arrival_id: "DBV",
      type: "1",
      date_range_start: "2027-06-01",
      date_range_end: "2027-06-30",
      round_trip_days: "7",
      adults: "1",
      stops: "1",
    });
  });

  it("caps the outbound range at 31 days", () => {
    expect(calendarParams({ origin: "PRG", destination: "BCN", from: "2027-01-01", to: "2027-04-30", nights: 2 }).date_range_end).toBe("2027-01-31");
  });
});

describe("Google Flights Calendar — normalisation", () => {
  it("turns recorded prices into indicative price-only offers (no invented details)", () => {
    const trips = calendarToItineraries(dbv, { origin: "VIE", destination: "DBV", currency: "CZK" });
    expect(trips).toHaveLength(30);
    expect(trips[0]).toMatchObject({ provider: "serpapi-calendar", completeness: "price-only", availabilityStatus: "indicative", nights: 7, departureTime: "", returnTime: "", segments: [] });
    expect(trips[0].totalPrice).toBe(1484);
    expect(trips.every((t, i) => i === 0 || (t.totalPrice ?? 0) >= (trips[i - 1].totalPrice ?? 0))).toBe(true);
  });

  it("skips entries without price or return date, deduplicates, and reports per-person prices", () => {
    const trips = calendarToItineraries(
      {
        prices: [
          { outbound_date: "2027-02-05", return_date: "2027-02-07", price: 3000 },
          { outbound_date: "2027-02-05", return_date: "2027-02-07", price: 3100 },
          { outbound_date: "2027-02-06", price: 1000 },
          { outbound_date: "2027-02-07", return_date: "2027-02-09", price: 0 },
          { outbound_date: "bad", return_date: "2027-02-09", price: 900 },
        ],
      },
      { origin: "PRG", destination: "BCN", currency: "CZK", adults: 2 },
    );
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ totalPrice: 1500, originalPrice: { amount: 3000, passengers: 2 }, passengers: 2, nights: 2 });
    // The source link opens Google Flights on this date pair, for these passengers.
    const url = new URL(trips[0].sourceUrl);
    expect(url.searchParams.get("hl")).toBe("cs");
    expect(decodeGoogleFlightsTfs(url.searchParams.get("tfs")!)).toEqual({
      tripType: "round-trip",
      legs: [
        { date: "2027-02-05", from: "PRG", to: "BCN" },
        { date: "2027-02-07", from: "BCN", to: "PRG" },
      ],
      adults: 2,
    });
  });

  it("shares the per-action credit budget and the response cache", async () => {
    const { impl, calls } = mockFetch([{ body: dbv }]);
    const { client } = makeClient(impl);
    const budget = new CreditBudget(3);
    const query = { origin: "VIE", destination: "DBV", from: "2027-06-01", to: "2027-06-30", nights: 7 };
    const first = await searchCalendar(client, query, { category: "interactive", budget, cacheTtlMinutes: 60, currency: "CZK" });
    const second = await searchCalendar(client, query, { category: "interactive", budget, cacheTtlMinutes: 60, currency: "CZK" });
    expect(first.charged).toBe(1);
    expect(second.fromCache).toBe(true);
    expect(budget.used).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("engine=google_flights_calendar");
    expect(JSON.stringify(first.itineraries)).not.toContain(TEST_KEY);
  });
});
