import { describe, expect, it } from "vitest";
import { collapseVariants, datesForDestination, flightVariantsFor, groupByDestination, preferredVariant } from "@/lib/discovery/browse";
import { emptyCatalogue, mergeItineraries } from "@/lib/discovery/catalogue";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { searchRoundTrip } from "@/lib/serpapi/flightsService";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import type { FlightOptionRaw, FlightsResponse } from "@/lib/serpapi/normalize";
import { matchRefreshedItinerary } from "@/lib/serpapi/offerRefresh";
import { makeClient, mockFetch, testConfig } from "@/lib/serpapi/__tests__/helpers";
import type { FlightSegment } from "@/lib/search/types";
import { rankVariants, variantMetrics, type VariantInput } from "../variantPolicy";

// ── Fixtures: PRG ⇄ SVQ, 1–5 Apr 2027 (illustrative prices) ─────────────────

function raw(flights: Array<[from: string, to: string, dep: string, arr: string, airline: string, number: string, minutes?: number]>, price: number, extra: Partial<FlightOptionRaw> = {}): FlightOptionRaw {
  return {
    price,
    flights: flights.map(([from, to, dep, arr, airline, number, minutes]) => ({
      departure_airport: { id: from, time: dep },
      arrival_airport: { id: to, time: arr },
      airline,
      flight_number: number,
      duration: minutes,
    })),
    ...extra,
  } as FlightOptionRaw;
}

const OUT_DIRECT = raw([["PRG", "SVQ", "2027-04-01 14:45", "2027-04-01 18:05", "Ryanair", "FR 8655", 200]], 3600, { departure_token: "tok-direct" });
// Google's round-trip prices of each return option (total for all passengers).
const RET_VIA_BCN_OVERNIGHT = raw(
  [
    ["SVQ", "BCN", "2027-04-05 22:15", "2027-04-05 23:59", "Vueling", "VY 1401", 104],
    ["BCN", "PRG", "2027-04-06 05:55", "2027-04-06 08:20", "Vueling", "VY 1230", 145],
  ],
  3629,
  { booking_token: "b-via" },
);
const RET_DIRECT = raw([["SVQ", "PRG", "2027-04-05 18:40", "2027-04-05 22:10", "Ryanair", "FR 8656", 210]], 3990, { booking_token: "b-direct" });

const outboundResponse: FlightsResponse = { best_flights: [OUT_DIRECT], search_metadata: { processed_at: "2026-12-04 10:00:00 UTC" } } as FlightsResponse;
const returnResponse = (options: FlightOptionRaw[]): FlightsResponse => ({ other_flights: options }) as FlightsResponse;

const QUERY = { origins: ["PRG"], destinations: ["SVQ"], outboundDate: "2027-04-01", returnDate: "2027-04-05", adults: 1 };

async function resolve(options: FlightOptionRaw[], adults = 1, directOnly = false) {
  const scale = (o: FlightOptionRaw) => ({ ...o, price: (o.price ?? 0) * adults });
  const { impl, calls } = mockFetch([{ body: { ...outboundResponse, best_flights: [scale(OUT_DIRECT)] } }, { body: returnResponse(options.map(scale)) }]);
  const { client, config } = makeClient(impl, testConfig());
  const result = await searchRoundTrip(client, config, { ...QUERY, adults, directOnly }, { category: "testing", manual: true, resolveReturns: 1 });
  return { result, calls };
}

function seg(from: string, to: string, dep: string, arr: string, number: string, minutes?: number): FlightSegment {
  return { origin: from, destination: to, departureDateTime: dep, arrivalDateTime: arr, carrierName: number.startsWith("FR") ? "Ryanair" : "Vueling", flightNumber: number, durationMinutes: minutes };
}

const OUT = [seg("PRG", "SVQ", "2027-04-01T14:45", "2027-04-01T18:05", "FR 8655", 200)];
const BACK_VIA = [seg("SVQ", "BCN", "2027-04-05T22:15", "2027-04-05T23:59", "VY 1401", 104), seg("BCN", "PRG", "2027-04-06T05:55", "2027-04-06T08:20", "VY 1230", 145)];
const BACK_DIRECT = [seg("SVQ", "PRG", "2027-04-05T18:40", "2027-04-05T22:10", "FR 8656", 210)];
const BACK_VIA_DAY = [seg("SVQ", "MAD", "2027-04-05T10:00", "2027-04-05T11:10", "VY 2001", 70), seg("MAD", "PRG", "2027-04-05T13:00", "2027-04-05T16:00", "VY 2002", 180)];

function offer(id: string, priceCzk: number, outbound: FlightSegment[], inbound: FlightSegment[], patch: Partial<CatalogueOffer> = {}): CatalogueOffer {
  return {
    id,
    origin: "PRG",
    originCity: "Praha",
    destinationCode: "SVQ",
    city: "Sevilla",
    country: "Španělsko",
    categories: ["city"],
    departDate: "2027-04-01",
    returnDate: "2027-04-05",
    nights: 4,
    priceCzk,
    flight: { airline: "Ryanair", direct: false, outbound, inbound, departureTime: "14:45", returnTime: "", completeness: outbound.length && inbound.length ? "complete" : outbound.length ? "outbound-only" : "price-only" },
    source: { provider: "serpapi-flights", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "live", url: "", linkType: "search", warnings: [] },
    discoveredVia: ["search"],
    firstSeenAt: "2026-12-04T00:00:00Z",
    lastCheckedAt: "2026-12-04T00:00:00Z",
    expiresAt: "2026-12-10T00:00:00Z",
    priceHistory: [],
    ...patch,
  } as CatalogueOffer;
}

// ── Variant policy ───────────────────────────────────────────────────────────

describe("flight variant policy", () => {
  const input = (priceCzk: number, inbound: FlightSegment[]): VariantInput => ({ priceCzk, outbound: OUT, inbound });

  it("recommends a direct flight that costs little more and keeps the connection as cheapest", () => {
    const ranked = rankVariants([input(3629, BACK_VIA), input(3990, BACK_DIRECT)], (x) => x);
    expect(ranked.map((v) => [v.role, v.item.priceCzk])).toEqual([
      ["recommended", 3990],
      ["cheapest", 3629],
    ]);
    expect(ranked[0].note).toContain("přímé lety");
    expect(ranked[0].note).toContain("361");
  });

  it("keeps the cheapest when the direct premium exceeds 500 Kč — the direct one is then the comfortable option", () => {
    const ranked = rankVariants([input(3629, BACK_VIA), input(4300, BACK_DIRECT)], (x) => x);
    expect(ranked.map((v) => [v.role, v.item.priceCzk])).toEqual([
      ["recommended", 3629],
      ["comfortable", 4300],
    ]);
  });

  it("needs both price conditions: 400 Kč but 20 % more is not recommended", () => {
    const ranked = rankVariants([input(2000, BACK_VIA), input(2400, BACK_DIRECT)], (x) => x);
    expect(ranked[0].item.priceCzk).toBe(2000);
  });

  it("does not duplicate a variant that is both cheapest and recommended", () => {
    const ranked = rankVariants([input(3500, BACK_DIRECT), input(3800, BACK_VIA)], (x) => x);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].role).toBe("recommended");
  });

  it("prefers a same-day connection over an overnight one within the thresholds", () => {
    const via = variantMetrics(input(3629, BACK_VIA));
    expect(via.overnight).toBe(true);
    expect(via.durationMinutes).toBe(200 + 104 + 356 + 145); // layover 23:59 → 05:55 included
    const ranked = rankVariants([input(3629, BACK_VIA), input(3800, BACK_VIA_DAY)], (x) => x);
    expect(ranked[0].item.inbound).toBe(BACK_VIA_DAY);
  });

  it("hides insignificant differences", () => {
    const slower = [seg("SVQ", "MAD", "2027-04-05T10:00", "2027-04-05T11:10", "VY 3001", 70), seg("MAD", "PRG", "2027-04-05T13:30", "2027-04-05T16:30", "VY 3002", 180)];
    expect(rankVariants([input(3700, BACK_VIA_DAY), input(3650, slower)], (x) => x)).toHaveLength(1);
  });

  it("never invents durations when times are missing", () => {
    const unknown = BACK_VIA.map((s) => ({ ...s, durationMinutes: undefined }));
    const metrics = variantMetrics(input(3629, unknown));
    expect(metrics.durationMinutes).toBeUndefined();
    expect(metrics.stops).toBe(1);
    expect(rankVariants([input(3629, unknown), input(3990, BACK_DIRECT)], (x) => x)[0].item.priceCzk).toBe(3990);
  });

  it("an explicit direct-only search never gets a connecting itinerary", () => {
    const ranked = rankVariants([input(3629, BACK_VIA), input(4500, BACK_DIRECT)], (x) => x, { directOnly: true });
    expect(ranked.map((v) => v.item.priceCzk)).toEqual([4500]);
    expect(rankVariants([input(3629, BACK_VIA)], (x) => x, { directOnly: true })).toEqual([]);
  });

  it("ignores incomplete itineraries", () => {
    expect(rankVariants([{ priceCzk: 3000, outbound: OUT, inbound: [] }], (x) => x)).toEqual([]);
  });
});

// ── Google Flights resolution ────────────────────────────────────────────────

describe("round-trip resolution evaluates every return option", () => {
  it("chooses the recommended return instead of the first one, with no extra request", async () => {
    // Same provider responses as before the patch: the old code took flightOptions(ret)[0] — the 3 629 Kč overnight connection.
    const { result, calls } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT]);
    expect(calls).toHaveLength(2); // outbound + one departure_token lookup, as before
    expect(result.credits).toBe(2);
    expect(result.combinations.map((t) => t.totalPrice)).toEqual([3629, 3990]);
    expect(result.complete).toHaveLength(1);
    expect(result.complete[0].totalPrice).toBe(3990);
    expect(result.complete[0].direct).toBe(true);
    // Each combination keeps its own booking token — never another combination's.
    expect(result.bookingTokens.get(result.complete[0].id)).toBe("b-direct");
  });

  it("keeps the connecting option when no direct alternative was returned", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT]);
    expect(result.complete[0].totalPrice).toBe(3629);
    expect(result.complete[0].direct).toBe(false);
  });

  it("compares per-person prices for several passengers", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT], 2);
    expect(result.combinations.map((t) => t.totalPrice)).toEqual([3629, 3990]);
    expect(result.combinations.map((t) => t.originalPrice?.amount)).toEqual([7258, 7980]);
    expect(result.complete[0].totalPrice).toBe(3990);
  });

  it("respects a direct-only search", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT], 1, true);
    expect(result.complete.every((t) => t.direct)).toBe(true);
  });
});

// ── Refresh matching ─────────────────────────────────────────────────────────

describe("price refresh keeps the selected itinerary", () => {
  it("confirms the exact original flights and uses their new price", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT]);
    const original = offer("prg-svq-via", 3500, OUT, BACK_VIA);
    const match = matchRefreshedItinerary(original, result.combinations);
    expect(match.status).toBe("confirmed");
    // The cheaper/recommended direct flight is NOT reported as the original's new price.
    expect(match.chosen?.totalPrice).toBe(3629);
  });

  it("reports when only different flights were found", async () => {
    const { result } = await resolve([RET_DIRECT]);
    const original = offer("prg-svq-via", 3500, OUT, BACK_VIA);
    expect(matchRefreshedItinerary(original, result.combinations)).toEqual({ status: "not-confirmed" });
  });

  it("resolves a price-only offer as a separate operation", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT]);
    const match = matchRefreshedItinerary(offer("prg-svq-explore", 3400, [], []), result.combinations);
    expect(match.status).toBe("resolved");
    expect(match.chosen?.totalPrice).toBe(3990);
  });

  it("keeps the known outbound of an outbound-only offer", async () => {
    const { result } = await resolve([RET_VIA_BCN_OVERNIGHT, RET_DIRECT]);
    const match = matchRefreshedItinerary(offer("prg-svq-out", 3400, OUT, []), result.combinations);
    expect(match.status).toBe("resolved");
    expect(match.chosen?.outboundSegments?.[0].flightNumber).toBe("FR 8655");
  });
});

// ── Catalogue identity and presentation ─────────────────────────────────────

describe("catalogue keeps genuine alternatives apart", () => {
  const NOW = new Date("2026-12-04T10:00:00Z");

  it("stores two different itineraries of the same airline and dates as two offers", async () => {
    const sameAirlineVia = raw(
      [
        ["SVQ", "BGY", "2027-04-05 09:00", "2027-04-05 11:30", "Ryanair", "FR 100", 150],
        ["BGY", "PRG", "2027-04-05 13:00", "2027-04-05 14:30", "Ryanair", "FR 101", 90],
      ],
      3700,
    );
    const { result } = await resolve([sameAirlineVia, RET_DIRECT]);
    const trips = result.combinations.map(normalizeCurrency);
    const merged = mergeItineraries(emptyCatalogue(), trips, { now: NOW, source: "search", ttlHours: 72 });
    expect(merged.state.offers).toHaveLength(2);
    const ids = merged.state.offers.map((o) => o.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids.some((id) => /-v[0-9a-f]{6}$/.test(id))).toBe(true);

    // Seeing the same flights again updates the same offer (stable ids for favourites and watched trips).
    const again = mergeItineraries(merged.state, trips, { now: NOW, source: "search", ttlHours: 72 });
    expect(again.state.offers.map((o) => o.id).sort()).toEqual([...ids].sort());
    expect(again.updated).toBe(2);
  });

  it("upgrades a price-only offer in place (existing links, favourites and watched trips keep working)", async () => {
    const { result } = await resolve([RET_DIRECT]);
    const trip = normalizeCurrency(result.combinations[0]);
    const first = mergeItineraries(emptyCatalogue(), [trip], { now: NOW, source: "search", ttlHours: 72 }).state;
    const id = first.offers[0].id;
    // Simulate the earlier price-only observation of the same airline + dates under that id.
    const priceOnly = { ...first.offers[0], priceCzk: 3400, flight: { ...first.offers[0].flight, outbound: [], inbound: [], completeness: "price-only" as const } };
    const merged = mergeItineraries({ ...first, offers: [priceOnly] }, [trip], { now: NOW, source: "search", ttlHours: 72 });
    expect(merged.state.offers.map((o) => o.id)).toEqual([id]);
    expect(merged.state.offers[0].flight.completeness).toBe("complete");
  });

  const via = offer("prg-svq-via", 3629, OUT, BACK_VIA, { flight: { airline: "Ryanair + Vueling", direct: false, outbound: OUT, inbound: BACK_VIA, departureTime: "14:45", returnTime: "22:15", completeness: "complete" } });
  const direct = offer("prg-svq-direct", 3990, OUT, BACK_DIRECT, { flight: { airline: "Ryanair", direct: true, outbound: OUT, inbound: BACK_DIRECT, departureTime: "14:45", returnTime: "18:40", completeness: "complete" } });
  const otherDate = offer("prg-svq-later", 2900, [], [], { departDate: "2027-04-10", returnDate: "2027-04-14" });

  it("shows one card per destination and one date per trip — the recommended variant", () => {
    const groups = groupByDestination([via, direct, otherDate]);
    expect(groups).toHaveLength(1);
    expect([groups[0].primary, ...groups[0].others].map((o) => o.id).sort()).toEqual(["prg-svq-direct", "prg-svq-later"]);
    expect(collapseVariants([via, direct, otherDate]).map((o) => o.id)).toEqual(["prg-svq-direct", "prg-svq-later"]);
    expect(preferredVariant([via, direct]).id).toBe("prg-svq-direct");
  });

  it("lists the dates with the recommended variant, but keeps the opened offer's own row", () => {
    expect(datesForDestination([via, direct, otherDate], otherDate).map((o) => o.id)).toEqual(["prg-svq-direct", "prg-svq-later"]);
    expect(datesForDestination([via, direct, otherDate], via).map((o) => o.id)).toEqual(["prg-svq-via", "prg-svq-later"]);
  });

  it("offers 'Varianty letu' from already loaded offers only (switching needs no request)", () => {
    const variants = flightVariantsFor([via, direct, otherDate], via);
    expect(variants.map((v) => [v.role, v.item.id])).toEqual([
      ["recommended", "prg-svq-direct"],
      ["cheapest", "prg-svq-via"],
    ]);
    expect(flightVariantsFor([otherDate], otherDate)).toEqual([]);
    expect(flightVariantsFor([via], via)).toEqual([]);
  });
});
