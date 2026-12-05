import { describe, expect, it } from "vitest";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { FlightSegment } from "@/lib/search/types";
import { resolveBookingPlan, type BookingPlan } from "../bookingPlan";
import { directionCarrier, flightNumberPrefix, segmentCarrier } from "../carriers";
import { buildFlightFallback, resolveFlightLink } from "../flightLink";
import { decodeGoogleFlightsTfs } from "../googleFlights";
import { arrivalDayOffset, dayOffsetLabel, journeyDurationMinutes } from "../journey";

// The shape SerpApi returns as google_flights_url: English UI, outbound flight EW 4228 pinned, 1 adult.
const EXACT_TFS = "CBsQAhpAEgoyMDI3LTAxLTA4IiAKA1BSRxIKMjAyNy0wMS0wOBoDQUxDKgJFVzIENDIyOGoHCAESA1BSR3IHCAESA0FMQxoeEgoyMDI3LTAxLTE1agcIARIDQUxDcgcIARIDUFJHQAFIAXABmAEB";
const GOOGLE_EXACT = `https://www.google.com/travel/flights?hl=en&gl=cz&curr=CZK&tfs=${EXACT_TFS}&tfu=EgIIAQ`;
const ROUND_TRIP_LEGS = [
  { date: "2027-01-08", from: "PRG", to: "ALC" },
  { date: "2027-01-15", from: "ALC", to: "PRG" },
];

function tfsOf(url: string) {
  const tfs = new URL(url).searchParams.get("tfs");
  if (!tfs) throw new Error(`no tfs in ${url}`);
  const decoded = decodeGoogleFlightsTfs(tfs);
  if (!decoded) throw new Error(`unreadable tfs in ${url}`);
  return decoded;
}

function seg(origin: string, destination: string, dep: string, arr: string, carrierName: string | undefined, flightNumber: string | undefined, durationMinutes?: number): FlightSegment {
  return { origin, destination, departureDateTime: dep, arrivalDateTime: arr, carrierName, flightNumber, durationMinutes };
}

function offer(outbound: FlightSegment[], inbound: FlightSegment[], patch: Partial<CatalogueOffer> = {}): CatalogueOffer {
  const departDate = outbound[0]?.departureDateTime.slice(0, 10) ?? "2027-01-08";
  const returnDate = inbound[0]?.departureDateTime.slice(0, 10) ?? "2027-01-15";
  const carriers = [...new Set([...outbound, ...inbound].map((s) => s.carrierName).filter(Boolean))];
  return {
    id: "test",
    origin: "PRG",
    originCity: "Praha",
    destinationCode: "ALC",
    city: "Alicante",
    country: "Španělsko",
    categories: ["beach"],
    departDate,
    returnDate,
    nights: 7,
    priceCzk: 4302,
    flight: { airline: carriers.join(" + ") || "Letecká společnost", direct: false, outbound, inbound, departureTime: "", returnTime: "", completeness: "complete" },
    source: { provider: "serpapi-flights", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "live", url: GOOGLE_EXACT, links: { googleFlights: GOOGLE_EXACT }, linkType: "search", warnings: [] },
    discoveredVia: ["scan"],
    firstSeenAt: "2026-12-03T00:00:00Z",
    lastCheckedAt: "2026-12-03T00:00:00Z",
    expiresAt: "2027-01-01T00:00:00Z",
    priceHistory: [],
    ...patch,
  } as CatalogueOffer;
}

// The reported itinerary: PRG→ALC with Eurowings, ALC→BCN→PRG with Vueling, overnight in Barcelona.
const EW_OUT = [seg("PRG", "ALC", "2027-01-08T06:10:00", "2027-01-08T09:10:00", "Eurowings", "EW 4228", 180)];
const VY_BACK = [
  seg("ALC", "BCN", "2027-01-15T19:50:00", "2027-01-15T21:00:00", "Vueling", "VY 1317", 70),
  seg("BCN", "PRG", "2027-01-16T07:30:00", "2027-01-16T10:00:00", "Vueling", "VY 1194", 150),
];
const FR_OUT = [seg("PRG", "ALC", "2027-01-08T06:10:00", "2027-01-08T09:10:00", "Ryanair", "FR 1234", 180)];
const FR_BACK = [seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", "Ryanair", "FR 1235", 180)];

function split(plan: BookingPlan) {
  if (plan.kind !== "split") throw new Error(`expected split plan, got ${plan.kind}`);
  return plan;
}

describe("journey duration and arrival day", () => {
  it("includes the overnight layover instead of summing airborne time", () => {
    // 70 min + 10 h 30 min in BCN + 150 min = 14 h 10 min (not 3 h 40 min).
    expect(journeyDurationMinutes(VY_BACK)).toBe(850);
    expect(arrivalDayOffset(VY_BACK)).toBe(1);
    expect(dayOffsetLabel(arrivalDayOffset(VY_BACK))).toBe("+1 den");
  });

  it("uses the provider duration for a direct flight and shows no day change", () => {
    expect(journeyDurationMinutes(EW_OUT)).toBe(180);
    expect(dayOffsetLabel(arrivalDayOffset(EW_OUT))).toBeUndefined();
  });

  it("does not infer missing durations or broken connections", () => {
    expect(journeyDurationMinutes([{ ...VY_BACK[0], durationMinutes: undefined }, VY_BACK[1]])).toBeUndefined();
    expect(journeyDurationMinutes([VY_BACK[0], { ...VY_BACK[1], origin: "GRO" }])).toBeUndefined();
    expect(journeyDurationMinutes([])).toBeUndefined();
  });

  it("labels longer day changes in Czech", () => {
    expect(dayOffsetLabel(2)).toBe("+2 dny");
    expect(dayOffsetLabel(-1)).toBe("−1 den");
  });
});

describe("carrier identification", () => {
  it("reads the IATA prefix of any flight number", () => {
    expect(flightNumberPrefix("EW 4228")).toBe("EW");
    expect(flightNumberPrefix("W4 6136")).toBe("W4");
    expect(flightNumberPrefix(undefined)).toBeUndefined();
  });

  it("treats the marketing flight number as the seller of a codeshare segment", () => {
    const codeshare = seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", "Eurowings", "VY 8000", 180);
    const carrier = segmentCarrier(codeshare);
    expect(carrier?.marketing?.id).toBe("vueling");
    expect(carrier?.operatedBy).toBe("Eurowings");
  });

  it("reports several airlines and missing data per direction", () => {
    expect(directionCarrier(VY_BACK).kind).toBe("single");
    expect(directionCarrier([...EW_OUT, ...VY_BACK]).kind).toBe("multi");
    expect(directionCarrier([seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", undefined, undefined, 180)]).kind).toBe("unknown");
  });
});

describe("booking plan", () => {
  it("keeps one round-trip action for a same-airline round trip", () => {
    const plan = resolveBookingPlan(offer(FR_OUT, FR_BACK), 2);
    expect(plan.kind).toBe("single");
    if (plan.kind !== "single") return;
    expect(plan.link.airlineName).toBe("Ryanair");
    expect(plan.link.url).toContain("isReturn=true");
    expect(plan.link.url).toContain("adults=2");
  });

  it("keeps one action for connecting flights of one airline", () => {
    const out = [
      seg("PRG", "BCN", "2027-01-08T06:00:00", "2027-01-08T08:30:00", "Vueling", "VY 1195", 150),
      seg("BCN", "ALC", "2027-01-08T10:00:00", "2027-01-08T11:10:00", "Vueling", "VY 1318", 70),
    ];
    const plan = resolveBookingPlan(offer(out, VY_BACK));
    expect(plan.kind).toBe("single");
    if (plan.kind === "single") expect(plan.link.airlineName).toBe("Vueling");
  });

  it("splits different outbound and return airlines into one-way links per direction", () => {
    const plan = split(resolveBookingPlan(offer(EW_OUT, VY_BACK)));
    const [out, back] = plan.directions;
    expect(out).toMatchObject({ label: "Tam", from: "PRG", to: "ALC", date: "2027-01-08", airlineName: "Eurowings", cta: "Otevřít u Eurowings" });
    expect(back).toMatchObject({ label: "Zpět", from: "ALC", to: "PRG", date: "2027-01-15", airlineName: "Vueling", cta: "Otevřít u Vueling" });
    // No verified one-way URL format for these airlines → official website, never a guessed deep link.
    expect(out.kind).toBe("airline-homepage");
    expect(out.url).toBe("https://www.eurowings.com");
    expect(back.url).toBe("https://www.vueling.com");
    // Google's own link (pinned flight) is kept, switched to Czech.
    const combined = new URL(plan.combined.url);
    expect(combined.pathname).toBe("/travel/flights");
    expect(combined.searchParams.get("tfs")).toBe(EXACT_TFS);
    expect(combined.searchParams.get("hl")).toBe("cs");
    expect(combined.searchParams.get("curr")).toBe("CZK");
    expect(combined.searchParams.get("tfu")).toBe("EgIIAQ");
  });

  it("never hands the whole round trip to the airline of one direction", () => {
    const link = resolveFlightLink(offer(EW_OUT, VY_BACK));
    expect(link.tier).toBe("google");
    expect(link.airlineName).not.toBe("Eurowings");
    expect(buildFlightFallback(offer(EW_OUT, VY_BACK)).airlineLink).toBeUndefined();
  });

  it("pre-fills a one-way airline search only where the URL format is known", () => {
    const plan = split(resolveBookingPlan(offer(FR_OUT, VY_BACK), 3));
    const out = plan.directions[0];
    expect(out.kind).toBe("airline-search");
    const url = new URL(out.url);
    expect(url.searchParams.get("isReturn")).toBe("false");
    expect(url.searchParams.get("dateOut")).toBe("2027-01-08");
    expect(url.searchParams.get("dateIn")).toBe("");
    expect(url.searchParams.get("originIata")).toBe("PRG");
    expect(url.searchParams.get("destinationIata")).toBe("ALC");
    expect(url.searchParams.get("adults")).toBe("3");
  });

  it("follows passenger count changes in every link", () => {
    const plan = split(resolveBookingPlan(offer(EW_OUT, [seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", "Vueling", "VY 1", 180), seg("PRG", "PRG", "2027-01-15T14:00:00", "2027-01-15T15:00:00", "Iberia", "IB 2", 60)]), 4));
    // Google's exact link keeps the pinned flight but now asks for 4 adults.
    expect(tfsOf(plan.combined.url)).toEqual({ tripType: "round-trip", legs: ROUND_TRIP_LEGS, adults: 4 });
    expect(new URL(plan.combined.url).searchParams.get("tfs")).toContain("IiAKA1BSRxIKMjAyNy0wMS0wOBoDQUxDKgJFVzIENDIyOG"); // pinned EW 4228
    expect(tfsOf(plan.directions[1].url)).toEqual({ tripType: "one-way", legs: [{ date: "2027-01-15", from: "ALC", to: "PRG" }], adults: 4 });
    // The natural-language fallback never carries the passenger count (it breaks Google's parser).
    expect(new URL(plan.directions[1].url).searchParams.get("q")).not.toContain("adults");
  });

  it("drops a provider link that does not match the offer and builds the search instead", () => {
    const moved = offer(EW_OUT, VY_BACK, { origin: "VIE" });
    const plan = split(resolveBookingPlan(moved, 2));
    const url = new URL(plan.combined.url);
    expect(url.pathname).toBe("/travel/flights/search");
    expect(tfsOf(plan.combined.url)).toEqual({
      tripType: "round-trip",
      legs: [
        { date: "2027-01-08", from: "VIE", to: "ALC" },
        { date: "2027-01-15", from: "ALC", to: "VIE" },
      ],
      adults: 2,
    });
  });

  it("the Google Flights fallback of a trip follows the chosen passengers", () => {
    const priceOnly = offer([], [], { source: { provider: "serpapi-explore", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "cached", url: "https://www.google.com/travel/explore", linkType: "search", warnings: [] } });
    for (const adults of [1, 2, 5]) {
      const link = resolveFlightLink(priceOnly, adults);
      expect(link.tier).toBe("google");
      expect(tfsOf(link.url)).toEqual({ tripType: "round-trip", legs: ROUND_TRIP_LEGS, adults });
      expect(new URL(link.url).searchParams.get("hl")).toBe("cs");
      expect(new URL(link.url).searchParams.get("curr")).toBe("CZK");
    }
  });

  it("uses a one-way Google Flights search for a direction sold by several airlines", () => {
    const back = [
      seg("ALC", "MAD", "2027-01-15T10:00:00", "2027-01-15T11:10:00", "Vueling", "VY 1400", 70),
      seg("MAD", "PRG", "2027-01-15T13:00:00", "2027-01-15T16:00:00", "Iberia", "IB 3150", 180),
    ];
    const plan = split(resolveBookingPlan(offer(EW_OUT, back)));
    expect(plan.directions[0].kind).toBe("airline-homepage");
    expect(plan.directions[1].kind).toBe("google-flights");
    expect(new URL(plan.directions[1].url).searchParams.get("q")).toBe("One way flights from ALC to PRG on 2027-01-15");
  });

  it("uses one Google Flights search when both directions mix airlines", () => {
    const out = [EW_OUT[0], seg("ALC", "ALC", "2027-01-08T10:00:00", "2027-01-08T11:00:00", "Vueling", "VY 9", 60)];
    const back = [VY_BACK[0], seg("BCN", "PRG", "2027-01-16T07:30:00", "2027-01-16T10:00:00", "Eurowings", "EW 9", 150)];
    const plan = resolveBookingPlan(offer(out, back));
    expect(plan.kind).toBe("single");
    if (plan.kind === "single") expect(plan.link.tier).toBe("google");
  });

  it("treats a codeshare by its marketing airline", () => {
    const back = [seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", "Eurowings", "VY 8000", 180)];
    const out = [seg("PRG", "ALC", "2027-01-08T06:10:00", "2027-01-08T09:10:00", "Vueling", "VY 8001", 180)];
    expect(resolveBookingPlan(offer(out, back)).kind).toBe("single");
  });

  it("does not guess an airline when segment airline data is missing", () => {
    const back = [seg("ALC", "PRG", "2027-01-15T10:00:00", "2027-01-15T13:00:00", undefined, undefined, 180)];
    const plan = resolveBookingPlan(offer(EW_OUT, back));
    expect(plan.kind).toBe("single");
    if (plan.kind === "single") expect(plan.link.tier).toBe("google");
  });

  it("falls back to a Google Flights search when the provider gave no booking link", () => {
    const priceOnly = offer([], [], {
      departDate: "2027-01-08",
      returnDate: "2027-01-15",
      flight: { airline: "Eurowings and Vueling", direct: false, outbound: [], inbound: [], departureTime: "", returnTime: "", completeness: "price-only" },
    });
    priceOnly.source = { ...priceOnly.source, url: "", links: undefined };
    const plan = resolveBookingPlan(priceOnly);
    expect(plan.kind).toBe("single");
    if (plan.kind !== "single") return;
    expect(plan.link.tier).toBe("google");
    expect(new URL(plan.link.url).searchParams.get("q")).toBe("Flights from PRG to ALC on 2027-01-08 through 2027-01-15");
  });

  it("keeps a verified offer link as the single action", () => {
    const verified = offer(EW_OUT, VY_BACK);
    verified.source = { ...verified.source, linkType: "exact", availabilityStatus: "verified", url: "https://example-provider.test/offer/1", sourceName: "Provider" };
    const plan = resolveBookingPlan(verified);
    expect(plan.kind).toBe("single");
    if (plan.kind === "single") expect(plan.link.tier).toBe("exact");
  });

  it("follows the selected date and a refreshed itinerary", () => {
    const later = split(
      resolveBookingPlan(
        offer([seg("PRG", "ALC", "2027-02-05T06:10:00", "2027-02-05T09:10:00", "Eurowings", "EW 4228", 180)], [seg("ALC", "PRG", "2027-02-12T19:50:00", "2027-02-12T23:00:00", "Vueling", "VY 1", 190)]),
      ),
    );
    expect(later.directions.map((d) => d.date)).toEqual(["2027-02-05", "2027-02-12"]);
    // A price refresh that returns a same-airline itinerary goes back to one action.
    expect(resolveBookingPlan(offer(FR_OUT, FR_BACK)).kind).toBe("single");
  });
});
