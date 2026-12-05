import { describe, expect, it } from "vitest";
import { DEFAULT_EXCLUDED_ROUTES } from "@/lib/discovery/routeRelevance";
import { rejectStopLeg, validateJourney, type EligibilityContext } from "../eligibility";
import { coordinateLookup } from "../geo";
import { buildItinerary } from "../itinerary";
import { decodeGoogleFlightsTfs } from "@/lib/flights/googleFlights";
import { legBooking, stayBookingLink } from "../legLinks";
import { selectCards } from "../routeScoring";
import { staysOf } from "../stays";
import type { EurotripLeg, EurotripSearchRequest } from "../types";
import { leg } from "./fixtureProvider";

const request: EurotripSearchRequest = {
  origins: ["PRG", "VIE"],
  departureWindow: { from: "2027-03-01", to: "2027-03-31" },
  nights: { min: 7, max: 12 },
  destinations: { min: 2, max: 2 },
  minNightsPerStop: 2,
  preferDirect: false,
  style: "any",
};
const lookup = coordinateLookup();
const ctx: EligibilityContext = { request, lookup, minHopKm: 300, excludedRoutes: DEFAULT_EXCLUDED_ROUTES, minDate: "2026-12-06" };

const good = (): EurotripLeg[] => [leg("PRG", "BCN", "2027-03-05", 1290), leg("BCN", "MXP", "2027-03-10", 390), leg("MXP", "PRG", "2027-03-15", 609)];

describe("eligibility", () => {
  it("accepts a valid journey", () => {
    expect(validateJourney(good(), ctx)).toEqual([]);
  });

  it("rejects incorrect chronology", () => {
    const legs = good();
    legs[1] = leg("BCN", "MXP", "2027-03-03", 390);
    expect(validateJourney(legs, ctx)).toContain("chronology");
  });

  it("rejects an insufficient stay", () => {
    const legs = good();
    legs[1] = leg("BCN", "MXP", "2027-03-06", 390); // 1 night in Barcelona, minimum is 2
    expect(validateJourney(legs, ctx)).toContain("short-stay");
  });

  it("rejects duplicate destinations — the same airport or the same city by another airport", () => {
    expect(rejectStopLeg("PRG", [leg("PRG", "FCO", "2027-03-05", 900)], leg("FCO", "CIA", "2027-03-08", 300), ctx)).toBe("duplicate");
    expect(rejectStopLeg("PRG", [leg("PRG", "MXP", "2027-03-05", 900)], leg("MXP", "BGY", "2027-03-08", 300), ctx)).toBe("duplicate");
    const legs = [leg("PRG", "BCN", "2027-03-03", 1000), leg("BCN", "MXP", "2027-03-06", 400), leg("MXP", "BCN", "2027-03-09", 400), leg("BCN", "PRG", "2027-03-12", 700)];
    expect(validateJourney(legs, { ...ctx, request: { ...request, destinations: { min: 3, max: 3 } } })).toContain("duplicate");
  });

  it("rejects regional hops, home airports and too-short hops", () => {
    expect(rejectStopLeg("PRG", [], leg("PRG", "VIE", "2027-03-05", 500), ctx)).toBe("home-airport");
    expect(rejectStopLeg("PRG", [], leg("PRG", "KTW", "2027-03-05", 500), ctx)).toBe("home-airport");
    // Barcelona → Girona is ~90 km: the same place.
    expect(rejectStopLeg("PRG", [leg("PRG", "BCN", "2027-03-05", 900)], leg("BCN", "GRO", "2027-03-08", 300), ctx)).toBe("duplicate");
    // Rome → Naples ~190 km: a real but too short hop between stops.
    expect(rejectStopLeg("PRG", [leg("PRG", "FCO", "2027-03-05", 900)], leg("FCO", "NAP", "2027-03-08", 300), ctx)).toBe("regional-hop");
  });

  it("accepts any selected home airport for the flight home, never an unselected one", () => {
    const legs = good();
    legs[2] = leg("MXP", "VIE", "2027-03-15", 500);
    expect(validateJourney(legs, ctx)).toEqual([]);
    expect(validateJourney(legs, { ...ctx, request: { ...request, origins: ["PRG"] } })).toContain("wrong-return");
    legs[2] = leg("MXP", "BRQ", "2027-03-15", 500);
    expect(validateJourney(legs, ctx)).toContain("wrong-return");
  });

  it("checks the number of visited destinations against the requested range", () => {
    expect(validateJourney(good(), { ...ctx, request: { ...request, destinations: { min: 3, max: 4 } } })).toEqual(["too-few-stops"]);
    const four = [leg("PRG", "BCN", "2027-03-03", 1000), leg("BCN", "MXP", "2027-03-06", 400), leg("MXP", "ATH", "2027-03-09", 900), leg("ATH", "PRG", "2027-03-12", 700)];
    expect(validateJourney(four, ctx)).toEqual(["too-many-stops"]);
    expect(validateJourney(four, { ...ctx, request: { ...request, destinations: { min: 2, max: 3 } } })).toEqual([]);
  });

  it("rejects trips longer than the requested length and the missing required destination", () => {
    const legs = good();
    legs[2] = leg("MXP", "PRG", "2027-03-20", 609); // 15 nights
    expect(validateJourney(legs, ctx)).toContain("too-long");
    expect(validateJourney(good(), { ...ctx, request: { ...request, requiredDestination: "LIS" } })).toContain("missing-required");
  });
});

describe("stays", () => {
  it("an overnight arrival shifts the check-in to the arrival day", () => {
    const legs = good();
    legs[0] = leg("PRG", "BCN", "2027-03-05", 1290, {
      completeness: "complete",
      arrivalDate: "2027-03-06",
      segments: [{ origin: "PRG", destination: "BCN", departureDateTime: "2027-03-05T23:30:00", arrivalDateTime: "2027-03-06T01:55:00", flightNumber: "FR 3040" }],
    });
    const stays = staysOf(legs);
    expect(stays[0]).toMatchObject({ code: "BCN", arriveDate: "2027-03-06", departDate: "2027-03-10", nights: 4 });
    // The same arrival makes a 2-night minimum fail when the onward flight leaves 2 days after departure.
    legs[1] = leg("BCN", "MXP", "2027-03-07", 390);
    expect(validateJourney(legs, ctx)).toContain("short-stay");
  });

  it("accommodation links use check-in = arrival and check-out = onward departure", () => {
    const stay = staysOf(good())[1];
    const link = stayBookingLink(stay, 2);
    const url = new URL(link.url);
    expect(url.searchParams.get("checkin")).toBe("2027-03-10");
    expect(url.searchParams.get("checkout")).toBe("2027-03-15");
    expect(url.searchParams.get("group_adults")).toBe("2");
    expect(url.searchParams.get("ss")).toBe("Milán");
  });
});

describe("costs and scoring", () => {
  it("aggregates per-person costs: flights + access + accommodation per stay + transfers", () => {
    const it2 = buildItinerary(good(), lookup);
    expect(it2.metrics.flightTotalCzk).toBe(1290 + 390 + 609);
    expect(it2.costLines[0].valueCzk).toBe(2289);
    expect(it2.metrics.estimatedTotalCzk).toBe(it2.costLines.reduce((s, l) => s + l.valueCzk, 0));
    const barcelona = it2.costLines.find((l) => l.label.startsWith("Ubytování Barcelona"))!;
    expect(barcelona.valueCzk).toBe(1500 * 5); // tripCost profile BCN × 5 nights
    expect(it2.metrics.countries).toBe(2);
  });

  it("roles: cheapest is the lowest flight sum, the experience pick stays within +25 %", () => {
    const a = buildItinerary(good(), lookup); // 2289, Spain + Italy
    const b = buildItinerary([leg("PRG", "BCN", "2027-03-05", 1290), leg("BCN", "NCE", "2027-03-10", 633), leg("NCE", "PRG", "2027-03-15", 700)], lookup); // 2623
    const c = buildItinerary([leg("PRG", "FCO", "2027-03-05", 900), leg("FCO", "BCN", "2027-03-10", 900), leg("BCN", "PRG", "2027-03-15", 2500)], lookup); // 4300
    const cards = selectCards([c, b, a], { preferDirect: false });
    expect(cards.find((card) => card.roles.includes("cheapest"))!.itinerary.id).toBe(a.id);
    const experience = cards.find((card) => card.roles.includes("experience"))!.itinerary;
    expect(experience.metrics.flightTotalCzk).toBeLessThanOrEqual(2289 * 1.25);
    expect(cards.map((card) => card.itinerary.id)).not.toContain(c.id);
    expect(new Set(cards.map((card) => card.itinerary.id)).size).toBe(cards.length);
  });

  it("the same route on other dates is collapsed to its cheapest dates", () => {
    const a = buildItinerary(good(), lookup);
    const later = buildItinerary([leg("PRG", "BCN", "2027-03-06", 1290), leg("BCN", "MXP", "2027-03-11", 390), leg("MXP", "PRG", "2027-03-16", 800)], lookup);
    expect(selectCards([later, a], { preferDirect: false }).map((card) => card.itinerary.id)).toEqual([a.id]);
  });
});

describe("leg booking links", () => {
  it("a price-only leg of one airline opens that airline's one-way search", () => {
    const booking = legBooking(leg("BCN", "MXP", "2027-03-10", 390, { airline: "Vueling" }), 2);
    expect(booking.airlineName).toBe("Vueling");
    expect(booking.google).toContain("One+way+flights+from+BCN+to+MXP+on+2027-03-10");
    const tfs = new URL(booking.google).searchParams.get("tfs");
    expect(tfs && decodeGoogleFlightsTfs(tfs)).toEqual({ tripType: "one-way", legs: [{ date: "2027-03-10", from: "BCN", to: "MXP" }], adults: 2 });
  });

  it("an unknown or mixed airline falls back to Google Flights one-way", () => {
    const booking = legBooking(leg("MXP", "PRG", "2027-03-15", 609, { airline: undefined }));
    expect(booking.primary.kind).toBe("google-flights");
    expect(legBooking(leg("MXP", "PRG", "2027-03-15", 609, { airline: "Ryanair + Wizz Air" })).primary.kind).toBe("google-flights");
  });
});
