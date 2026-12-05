import { describe, expect, it, vi } from "vitest";
import { emptyCatalogue, mergeItineraries } from "@/lib/discovery/catalogue";
import { priceKindOf, priceOnlySourceName } from "@/lib/discovery/presentation";
import { IgnavAdapter } from "@/lib/search/adapters/ignavAdapter";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import type { TravelSearchRequest } from "@/lib/search/types";
import { IgnavClient, IgnavError, type IgnavFareSource } from "../client";
import { getIgnavConfig, isIgnavActive, type IgnavConfig } from "../config";
import { ignavCalendarToOptions, ignavItineraryToOption } from "../normalize";
import type { IgnavCalendarResponse, IgnavFareResponse, IgnavItinerary } from "../types";
import calendarFixture from "./fixtures/cheapest-dates-PRG-FCO.json";
import oneWayCalendarFixture from "./fixtures/cheapest-dates-oneway-OSR-STN.json";
import roundTripFixture from "./fixtures/round-trip-PRG-FCO.json";

// Recorded live on 2026-12-05 (market CZ, 1 adult); trimmed, no key, no booking links.
const roundTrip = roundTripFixture as IgnavFareResponse;
const calendar = calendarFixture as IgnavCalendarResponse;
const oneWayCalendar = oneWayCalendarFixture as IgnavCalendarResponse;
const NOW = new Date("2026-12-05T13:30:00Z");
const exactCtx = { departDate: "2027-02-04", returnDate: "2027-02-08", adults: 1, observedAt: roundTrip.observed_at };
const config: IgnavConfig = { apiKey: "test-key-not-real", enabled: true, market: "CZ", maxRequestsPerSearch: 3, timeoutMs: 20_000 };

function request(patch: Partial<TravelSearchRequest> = {}): TravelSearchRequest {
  return {
    wish: "",
    origins: ["PRG"],
    destinationCodes: ["FCO"],
    dateFrom: "2027-01-15",
    dateTo: "2027-02-14",
    minNights: 3,
    maxNights: 3,
    baggage: "backpack",
    avoidEarlyFlights: false,
    directOnly: false,
    weekendOnly: false,
    destinationMode: "any",
    intent: "value",
    ...patch,
  };
}

function fakeSource(overrides: Partial<IgnavFareSource> = {}) {
  return {
    cheapestDates: vi.fn(overrides.cheapestDates ?? (async () => calendar)),
    roundTrip: vi.fn(overrides.roundTrip ?? (async (q) => ({ ...roundTrip, origin: q.origin, departure_date: q.departureDate, return_date: q.returnDate }))),
  } satisfies IgnavFareSource;
}

describe("Ignav normalisation (recorded live responses)", () => {
  it("maps an exact round-trip result to a complete itinerary with its real price, currency and observation time", () => {
    const trip = ignavItineraryToOption(roundTrip.itineraries[0], exactCtx);
    expect(trip).toMatchObject({
      provider: "ignav",
      source: "Ignav",
      completeness: "complete",
      priceStatus: "live",
      availabilityStatus: "indicative",
      origin: "PRG",
      destinationAirportCode: "FCO",
      dates: { depart: "2027-02-04", return: "2027-02-08" },
      nights: 4,
      totalPrice: 1688,
      currency: "CZK",
      originalPrice: { amount: 1688, currency: "CZK", passengers: 1 },
      passengers: 1,
      airline: "Wizz Air",
      direct: true,
      stops: 0,
      departureTime: "09:25",
      returnTime: "06:45",
      sourceDataAt: "2026-12-05T13:30:10.410Z",
    });
    expect(trip?.outboundSegments).toEqual([
      { origin: "PRG", destination: "FCO", departureDateTime: "2027-02-04T09:25:00", arrivalDateTime: "2027-02-04T11:20:00", carrierName: "Wizz Air", flightNumber: "W4 6136", durationMinutes: 115 },
    ]);
    expect(trip?.inboundSegments[0]).toMatchObject({ origin: "FCO", destination: "PRG", flightNumber: "W4 6135" });
    expect(trip?.sourceUrl).toMatch(/^https:\/\/www\.google\.com\/travel\/flights\/search\?/);
    expect(trip?.id).toBe("ignav-PRG-FCO-2027-02-04-2027-02-08-W46136-W46135");
  });

  it("states connections and layovers from the segments, never assumes direct", () => {
    const viaBelgrade = roundTrip.itineraries.find((it) => it.outbound.segments.length > 1) as IgnavItinerary;
    const trip = ignavItineraryToOption(viaBelgrade, exactCtx);
    expect(trip?.direct).toBe(false);
    expect(trip?.stops).toBe(1);
    expect(trip?.segments).toHaveLength(4);
    expect(trip?.layoverHours).toBeGreaterThan(0);
  });

  it("keeps the whole-party fare in originalPrice and compares per person", () => {
    const trip = ignavItineraryToOption(roundTrip.itineraries[0], { ...exactCtx, adults: 2 });
    expect(trip?.totalPrice).toBe(844);
    expect(trip?.originalPrice).toEqual({ amount: 1688, currency: "CZK", passengers: 2 });
    expect(trip?.passengers).toBe(2);
  });

  it("drops incomplete or unusable results and marks unverified prices as estimates", () => {
    const base = roundTrip.itineraries[0];
    expect(ignavItineraryToOption({ ...base, inbound: undefined }, exactCtx)).toBeUndefined();
    expect(ignavItineraryToOption({ ...base, price: { ...base.price, amount: 0 } }, exactCtx)).toBeUndefined();
    const foreign = { ...base, outbound: { ...base.outbound, segments: base.outbound.segments.map((s) => ({ ...s, departure_airport: "MUC" })) } };
    expect(ignavItineraryToOption(foreign, exactCtx)).toBeUndefined();
    const unverified = ignavItineraryToOption({ ...base, price: { ...base.price, status: "unverified" } }, exactCtx);
    expect(unverified?.priceStatus).toBe("estimated");
    expect(ignavItineraryToOption(base, { ...exactCtx, observedAt: null })?.sourceDataAt).toBeUndefined();
  });

  it("turns calendar dates into separate price-only estimates, cheapest first", () => {
    const options = ignavCalendarToOptions(calendar, { adults: 1 });
    expect(options).toHaveLength(31);
    expect(options[0]).toMatchObject({
      provider: "ignav-calendar",
      completeness: "price-only",
      priceStatus: "estimated",
      totalPrice: 1538,
      currency: "CZK",
      nights: 3,
      airline: "Letecká společnost",
      direct: false,
      sourceDataAt: "2026-12-05T13:29:07.136Z",
    });
    expect(options.every((o) => o.segments.length === 0 && o.departureTime === "")).toBe(true);
    expect(options.map((o) => o.totalPrice)).toEqual([...options.map((o) => o.totalPrice)].sort((a, b) => (a ?? 0) - (b ?? 0)));
  });

  it("ignores one-way calendar dates (no return date) and dates without a price", () => {
    expect(ignavCalendarToOptions(oneWayCalendar, { adults: 1 })).toEqual([]);
    expect(ignavCalendarToOptions({ ...calendar, dates: [{ departure_date: "2027-01-20", return_date: "2027-01-23", price: null, status: "no_price" }] }, { adults: 1 })).toEqual([]);
  });
});

describe("Ignav client", () => {
  it("sends the key only in the header and the documented JSON body", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(roundTrip), { status: 200 }));
    const client = new IgnavClient("secret-key-value", { market: "CZ", fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.roundTrip({ origin: "PRG", destination: "FCO", adults: 2, maxStops: 5, departureDate: "2027-02-04", returnDate: "2027-02-08" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ignav.com/api/fares/round-trip");
    expect(url).not.toContain("secret-key-value");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Api-Key"]).toBe("secret-key-value");
    expect(String(init.body)).not.toContain("secret-key-value");
    expect(JSON.parse(String(init.body))).toEqual({ origin: "PRG", destination: "FCO", adults: 2, max_stops: 2, market: "CZ", departure_date: "2027-02-04", return_date: "2027-02-08" });

    await client.cheapestDates({ origin: "PRG", destination: "FCO", adults: 1, from: "2027-01-15", to: "2027-02-14", stayDays: 3 });
    const [calendarUrl, calendarInit] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(calendarUrl).toBe("https://ignav.com/api/fares/cheapest-dates");
    expect(JSON.parse(String(calendarInit.body))).toEqual({ origin: "PRG", destination: "FCO", adults: 1, market: "CZ", departure_date_range: { start: "2027-01-15", end: "2027-02-14" }, stay_days: 3 });
  });

  it("maps documented errors without echoing the key", async () => {
    const answer = (status: number, body: unknown = { error: { code: "x" } }) =>
      new IgnavClient("secret-key-value", { fetchImpl: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch });
    const query = { origin: "PRG", destination: "FCO", adults: 1, departureDate: "2027-02-04", returnDate: "2027-02-08" };
    await expect(answer(401).roundTrip(query)).rejects.toMatchObject({ code: "auth" });
    await expect(answer(402, { error: { code: "billing_required" } }).roundTrip(query)).rejects.toMatchObject({ code: "billing" });
    await expect(answer(429, { error: { code: "monthly_spend_limit_reached" } }).roundTrip(query)).rejects.toMatchObject({ code: "billing" });
    await expect(answer(424).roundTrip(query)).rejects.toMatchObject({ code: "upstream" });
    const down = new IgnavClient("secret-key-value", { fetchImpl: (async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch });
    const error = await down.roundTrip(query).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IgnavError);
    expect((error as IgnavError).code).toBe("network");
    expect((error as IgnavError).message).not.toContain("secret-key-value");
  });
});

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe("Ignav config", () => {
  it("is opt-in: a key alone does not enable it", () => {
    expect(isIgnavActive(getIgnavConfig(env({ IGNAV_API_KEY: "k" })))).toBe(false);
    expect(isIgnavActive(getIgnavConfig(env({ IGNAV_API_KEY: "k", IGNAV_ENABLED: "true" })))).toBe(true);
    expect(isIgnavActive(getIgnavConfig(env({ IGNAV_ENABLED: "true" })))).toBe(false);
    const bounded = getIgnavConfig(env({ IGNAV_MAX_REQUESTS_PER_SEARCH: "50", IGNAV_MARKET: "nope" }));
    expect(bounded.maxRequestsPerSearch).toBe(6);
    expect(bounded.market).toBe("CZ");
  });
});

describe("Ignav adapter", () => {
  it("flexible dates: one calendar request, exact search for the cheapest date, calendar estimates kept apart", async () => {
    const source = fakeSource();
    const result = await new IgnavAdapter(config, { source, now: () => NOW }).searchTrips(request());
    expect(source.cheapestDates).toHaveBeenCalledTimes(1);
    expect(source.cheapestDates.mock.calls[0][0]).toMatchObject({ origin: "PRG", destination: "FCO", stayDays: 3, from: "2027-01-15", adults: 1 });
    expect(source.roundTrip).toHaveBeenCalledTimes(1);
    // The cheapest calendar date (1538 CZK on 15 Jan) is the one searched exactly.
    expect(source.roundTrip.mock.calls[0][0]).toMatchObject({ departureDate: "2027-01-15", returnDate: "2027-01-18" });
    expect(result.status).toBe("success");
    expect(result.requestCount).toBe(2);
    const complete = result.results.filter((t) => t.provider === "ignav");
    const estimates = result.results.filter((t) => t.provider === "ignav-calendar");
    expect(complete.length).toBeGreaterThan(0);
    expect(complete.every((t) => t.completeness === "complete")).toBe(true);
    expect(estimates).toHaveLength(3);
    expect(estimates.every((t) => t.completeness === "price-only")).toBe(true);
    expect(estimates.some((t) => t.dates.depart === "2027-01-15")).toBe(false);
    expect(result.warnings.join(" ")).toContain("kalendáře Ignav");
  });

  it("exact dates: no calendar request", async () => {
    const source = fakeSource();
    const result = await new IgnavAdapter(config, { source, now: () => NOW }).searchTrips(request({ dateFrom: "2027-02-04", dateTo: "2027-02-08", datePrecision: "exact", minNights: undefined, maxNights: undefined }));
    expect(source.cheapestDates).not.toHaveBeenCalled();
    expect(source.roundTrip.mock.calls[0][0]).toMatchObject({ departureDate: "2027-02-04", returnDate: "2027-02-08" });
    expect(result.requestCount).toBe(1);
    expect(result.results.every((t) => t.provider === "ignav")).toBe(true);
  });

  it("stays within the per-search request cap and says which routes it skipped", async () => {
    const source = fakeSource();
    const result = await new IgnavAdapter(config, { source, now: () => NOW }).searchTrips(request({ origins: ["PRG", "VIE", "BRQ"] }));
    expect(source.cheapestDates).toHaveBeenCalledTimes(1);
    expect(source.roundTrip).toHaveBeenCalledTimes(2);
    expect(result.requestCount).toBe(3);
    expect(result.warnings.join(" ")).toContain("2 z 3 tras");
  });

  it("passes direct-only and stop limits to Ignav", async () => {
    const source = fakeSource();
    await new IgnavAdapter(config, { source, now: () => NOW }).searchTrips(request({ directOnly: true }));
    expect(source.cheapestDates.mock.calls[0][0].maxStops).toBe(0);
    expect(source.roundTrip.mock.calls[0][0].maxStops).toBe(0);
  });

  it("drops absurd calendar outliers before choosing a date", async () => {
    const dates = [
      { departure_date: "2027-01-20", return_date: "2027-01-23", price: { amount: 51_004, currency: "CZK", status: "unverified" as const } },
      { departure_date: "2027-01-22", return_date: "2027-01-25", price: { amount: 414, currency: "CZK", status: "unverified" as const } },
    ];
    const source = fakeSource({ cheapestDates: async () => ({ ...calendar, dates }) });
    const result = await new IgnavAdapter(config, { source, now: () => NOW }).searchTrips(request());
    expect(source.roundTrip.mock.calls[0][0].departureDate).toBe("2027-01-22");
    expect(result.results.some((t) => (t.totalPrice ?? 0) > 50_000)).toBe(false);
  });

  it("keeps calendar estimates when the exact search fails, and reports a calendar failure as an error", async () => {
    const failingExact = fakeSource({ roundTrip: async () => Promise.reject(new IgnavError("Ignav nedokázal dotaz dokončit (HTTP 424).", "upstream")) });
    const partial = await new IgnavAdapter(config, { source: failingExact, now: () => NOW }).searchTrips(request());
    expect(partial.status).toBe("success");
    expect(partial.results.length).toBe(3);
    expect(partial.results.every((t) => t.provider === "ignav-calendar")).toBe(true);
    expect(partial.warnings.join(" ")).toContain("424");

    const failingCalendar = fakeSource({ cheapestDates: async () => Promise.reject(new IgnavError("Ignav: vyčerpaný limit nebo chybí fakturace (HTTP 402).", "billing")) });
    const failed = await new IgnavAdapter(config, { source: failingCalendar, now: () => NOW }).searchTrips(request());
    expect(failed.status).toBe("error");
    expect(failingCalendar.roundTrip).not.toHaveBeenCalled();
  });

  it("never runs for discovery, automated or destination-less searches, or without opt-in", async () => {
    const source = fakeSource();
    const adapter = new IgnavAdapter(config, { source, now: () => NOW });
    expect((await adapter.searchTrips(request({ purpose: "discovery" }))).status).toBe("skipped");
    expect((await adapter.searchTrips(request({ automated: true }))).status).toBe("skipped");
    expect((await adapter.searchTrips(request({ destinationCodes: undefined }))).status).toBe("skipped");
    expect(source.cheapestDates).not.toHaveBeenCalled();
    expect(source.roundTrip).not.toHaveBeenCalled();
    expect(new IgnavAdapter({ ...config, enabled: false }).isConfigured()).toBe(false);
  });
});

describe("Ignav offers in the catalogue", () => {
  it("stores complete itineraries as current prices and calendar dates as indicative estimates", () => {
    const exact = normalizeCurrency(ignavItineraryToOption(roundTrip.itineraries[0], exactCtx)!);
    const estimate = normalizeCurrency(ignavCalendarToOptions(calendar, { adults: 1 })[0]);
    const { state } = mergeItineraries(emptyCatalogue(), [exact, estimate], { now: NOW, source: "search", ttlHours: 72 });
    const byProvider = new Map(state.offers.map((o) => [o.source.provider, o]));
    expect(priceKindOf(byProvider.get("ignav")!)).toBe("current");
    expect(byProvider.get("ignav")?.flight.completeness).toBe("complete");
    expect(priceKindOf(byProvider.get("ignav-calendar")!)).toBe("indicative");
    expect(priceOnlySourceName(byProvider.get("ignav-calendar")!)).toBe("cenovém kalendáři Ignav");
  });
});
