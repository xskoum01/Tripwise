import { describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "@/lib/config/env";
import { emptyCatalogue, mergeItineraries } from "@/lib/discovery/catalogue";
import { offerFromItinerary } from "@/lib/discovery/offerFactory";
import { travelpayoutsAdmission } from "@/lib/discovery/sourcePolicy";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { itineraryInsight } from "@/lib/intelligence/priceEvidence";
import { TravelpayoutsAdapter } from "@/lib/search/adapters/travelpayoutsAdapter";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import type { ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import { runWatchCheck } from "@/lib/watch/matching";
import { defaultCriteria, EMPTY_WATCH_STATE } from "@/lib/watch/model";
import { addRule } from "@/lib/watch/state";
import { TravelpayoutsClient, TravelpayoutsError, type TravelpayoutsPriceSource } from "../client";
import { aviasalesLink, normalizeTravelpayoutsTicket, stopsOf, ticketObservedAt } from "../normalize";
import type { TravelpayoutsTicket } from "../types";
import recorded from "./fixtures/prices-for-dates-PRG-2027-01.json";

const NOW = new Date("2026-12-05T10:00:00Z");
const tickets = recorded.data as TravelpayoutsTicket[];
const ctx = { requestedOrigin: "PRG" as const, currency: "CZK", now: NOW };
const env = { travelpayoutsToken: "test-token-not-real" } as ServerEnv;
const byAirline = (code: string) => tickets.find((t) => t.airline === code) as TravelpayoutsTicket;

function request(patch: Partial<TravelSearchRequest> = {}): TravelSearchRequest {
  return {
    wish: "",
    origins: ["PRG"],
    dateFrom: "2027-01-01",
    dateTo: "2027-01-31",
    baggage: "backpack",
    avoidEarlyFlights: false,
    directOnly: false,
    weekendOnly: false,
    destinationMode: "any",
    intent: "value",
    ...patch,
  };
}

describe("Travelpayouts normalisation (recorded live response)", () => {
  it("keeps only stated facts: price-only, no invented segments, arrival or baggage", () => {
    const trip = normalizeTravelpayoutsTicket(byAirline("FR"), ctx) as ItineraryOption;
    expect(trip.completeness).toBe("price-only");
    expect(trip.segments).toEqual([]);
    expect(trip.outboundSegments).toEqual([]);
    expect(trip.inboundSegments).toEqual([]);
    expect(trip.baggageIncluded).toBeUndefined();
    expect(trip.departureTime).toBe("21:25");
    expect(trip.returnTime).toBe("19:30");
    expect(trip.priceStatus).toBe("cached");
    expect(trip.availabilityStatus).toBe("indicative");
    expect(trip.sourceConfidence).toBe("cached");
  });

  it("never assigns the outbound carrier to a return flight", () => {
    for (const ticket of tickets) {
      const trip = normalizeTravelpayoutsTicket(ticket, ctx);
      expect(trip?.inboundSegments.some((s) => s.carrierName)).toBe(false);
    }
  });

  it("reads connections only from stated transfers; missing is unknown, not direct", () => {
    expect(stopsOf({ transfers: 0, return_transfers: 0 }, false)).toBe(0);
    expect(stopsOf({ transfers: 1, return_transfers: 0 }, false)).toBe(1);
    expect(stopsOf({ transfers: 0 }, false)).toBeUndefined();
    expect(stopsOf({}, false)).toBeUndefined();
    const unknown = normalizeTravelpayoutsTicket({ ...byAirline("FR"), transfers: undefined, return_transfers: undefined }, ctx) as ItineraryOption;
    expect(unknown.direct).toBe(false);
    expect(unknown.stops).toBeUndefined();
    const pegasus = normalizeTravelpayoutsTicket(byAirline("PC"), ctx) as ItineraryOption;
    expect(pegasus.direct).toBe(false);
    expect(pegasus.stops).toBe(1);
  });

  it("uses the actual airports and drops tickets from airports Tripwise does not serve", () => {
    const milan = normalizeTravelpayoutsTicket(byAirline("U2"), ctx) as ItineraryOption;
    expect(milan.destinationAirportCode).toBe("MXP"); // city code MIL in `destination`
    const fromVienna = normalizeTravelpayoutsTicket({ ...byAirline("FR"), origin_airport: "VIE" }, ctx) as ItineraryOption;
    expect(fromVienna.origin).toBe("VIE");
    expect(fromVienna.warnings?.some((w) => w.includes("VIE"))).toBe(true);
    expect(normalizeTravelpayoutsTicket({ ...byAirline("FR"), origin_airport: "MUC" }, ctx)).toBeUndefined();
  });

  it("keeps the price per one adult in the response currency", () => {
    const trip = normalizeTravelpayoutsTicket(byAirline("W6"), ctx) as ItineraryOption;
    expect(trip.passengers).toBe(1);
    expect(trip.originalPrice).toEqual({ amount: byAirline("W6").price, currency: "CZK", passengers: 1 });
    expect(normalizeCurrency(trip).priceCzk).toBe(byAirline("W6").price);
  });

  it("preserves when the price was found (found_at, else the link search_date)", () => {
    expect(ticketObservedAt(byAirline("FR"), NOW)).toBe("2026-11-28T00:00:00.000Z");
    expect(ticketObservedAt({ found_at: "2026-12-04T18:30:00Z", link: byAirline("FR").link }, NOW)).toBe("2026-11-28T00:00:00.000Z");
    expect(ticketObservedAt({ found_at: "2026-12-04T18:30:00Z" }, NOW)).toBe("2026-12-04T18:30:00.000Z");
    expect(ticketObservedAt({ link: "/search/PRG1601TRN23011" }, NOW)).toBeUndefined();
    expect(ticketObservedAt({ found_at: "2027-01-01T00:00:00Z" }, NOW)).toBeUndefined(); // future = not trusted
    const trip = normalizeTravelpayoutsTicket(byAirline("FR"), ctx) as ItineraryOption;
    expect(trip.sourceDataAt).toBe("2026-11-28T00:00:00.000Z");
  });

  it("links only to aviasales.com and adds a marker only when configured", () => {
    expect(aviasalesLink(byAirline("FR").link)).toMatch(/^https:\/\/www\.aviasales\.com\/search\/PRG1601TRN23011\?/);
    expect(aviasalesLink(byAirline("FR").link)).not.toContain("marker=");
    expect(aviasalesLink(byAirline("FR").link, "12345")).toContain("marker=12345");
    expect(aviasalesLink("https://evil.example/x")).toBe("https://www.aviasales.com/");
  });
});

describe("Travelpayouts adapter", () => {
  const source = (impl: TravelpayoutsPriceSource["pricesForDates"]): TravelpayoutsPriceSource => ({ pricesForDates: vi.fn(impl) });
  const config = { maxAgeHours: 72, catalogueEnabled: false };

  it("drops prices older than the configured age and says so", async () => {
    const adapter = new TravelpayoutsAdapter(env, { source: source(async () => ({ tickets, currency: "CZK" })), config, now: () => NOW });
    const result = await adapter.searchTrips(request());
    // Fixture search dates: 28.11, 3.12, 29.11, 2.12, 3.12, 1.12 (start of day) → at 5.12 10:00 only 3.12 is within 72 h.
    expect(result.results.map((t) => t.destinationAirportCode).sort()).toEqual(["MXP", "VNO"]);
    expect(result.warnings.some((w) => w.includes("starších než 72 h"))).toBe(true);
    expect(result.status).toBe("success");
  });

  it("asks for a named destination instead of every destination", async () => {
    const spy = vi.fn(async () => ({ tickets: [], currency: "CZK" }));
    const adapter = new TravelpayoutsAdapter(env, { source: { pricesForDates: spy }, config, now: () => NOW });
    await adapter.searchTrips(request({ destinationCodes: ["BCN"] }));
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ origin: "PRG", destination: "BCN", departureAt: "2027-01", oneWay: false }));
  });

  it("an unavailable API yields an error result, never a thrown search", async () => {
    const adapter = new TravelpayoutsAdapter(env, {
      source: source(async () => {
        throw new TravelpayoutsError("Travelpayouts není dostupný.", "network");
      }),
      config,
      now: () => NOW,
    });
    const result = await adapter.searchTrips(request({ origins: ["PRG", "VIE"] }));
    expect(result.status).toBe("error");
    expect(result.results).toEqual([]);
    expect(result.errorMessage).toBe("Travelpayouts není dostupný.");
  });

  it("is skipped without a token", async () => {
    const result = await new TravelpayoutsAdapter({} as ServerEnv).searchTrips(request());
    expect(result.status).toBe("skipped");
  });
});

describe("Travelpayouts client", () => {
  it("sends the token only in the header, never in the URL, and maps HTTP errors", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: true, data: tickets, currency: "czk" }), { status: 200 }));
    const client = new TravelpayoutsClient("secret-token-value", { fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await client.pricesForDates({ origin: "PRG", departureAt: "2027-01", oneWay: false, direct: false, limit: 30 });
    expect(result.currency).toBe("CZK");
    expect(result.tickets).toHaveLength(tickets.length);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("secret-token-value");
    expect(url).toContain("/aviasales/v3/prices_for_dates?");
    expect((init.headers as Record<string, string>)["X-Access-Token"]).toBe("secret-token-value");

    const limited = new TravelpayoutsClient("t", { fetchImpl: (async () => new Response("", { status: 429 })) as unknown as typeof fetch });
    await expect(limited.pricesForDates({ origin: "PRG", departureAt: "2027-01", oneWay: false, direct: false, limit: 30 })).rejects.toMatchObject({ code: "rate_limit" });
    const down = new TravelpayoutsClient("t", { fetchImpl: (async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch });
    await expect(down.pricesForDates({ origin: "PRG", departureAt: "2027-01", oneWay: false, direct: false, limit: 30 })).rejects.toMatchObject({ code: "network" });
  });
});

describe("cached Travelpayouts prices in the catalogue", () => {
  const opts = { now: NOW, source: "scan" as const, ttlHours: 72 };
  const fresh = normalizeCurrency(normalizeTravelpayoutsTicket(byAirline("W6"), ctx) as ItineraryOption);
  const allow = travelpayoutsAdmission({ catalogueEnabled: true });

  it("stays out of the shared catalogue unless explicitly enabled", () => {
    expect(mergeItineraries(emptyCatalogue(), [fresh], { ...opts, admit: travelpayoutsAdmission({ catalogueEnabled: false }) }).added).toBe(0);
    expect(mergeItineraries(emptyCatalogue(), [fresh], { ...opts, admit: allow }).added).toBe(1);
    // An observation without a known time could never expire honestly.
    expect(mergeItineraries(emptyCatalogue(), [{ ...fresh, sourceDataAt: undefined }], { ...opts, admit: allow }).added).toBe(0);
  });

  it("is stored with its real observation time, so freshness and expiry are not reset", () => {
    const { state } = mergeItineraries(emptyCatalogue(), [fresh], { ...opts, admit: allow });
    expect(state.offers[0].lastCheckedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(state.offers[0].source.sourceDataAt).toBe("2026-12-03T00:00:00.000Z");
    expect(state.offers[0].flight.completeness).toBe("price-only");
  });

  it("never overwrites another provider's offer for the same trip (no false price drop)", () => {
    const primary = { ...fresh, provider: "serpapi-explore" as const, source: "Google Flights", priceCzk: 1600, totalPrice: 1600, sourceDataAt: "2026-12-02T12:00:00.000Z" };
    const first = mergeItineraries(emptyCatalogue(), [primary], { ...opts, admit: allow }).state;
    const cheaperCached = { ...fresh, priceCzk: 900, totalPrice: 900 };
    const { state } = mergeItineraries(first, [cheaperCached], { ...opts, admit: allow });
    expect(state.offers).toHaveLength(1);
    expect(state.offers[0].priceCzk).toBe(1600);
    expect(state.offers[0].source.provider).toBe("serpapi-explore");
    expect(state.offers[0].priceHistory).toHaveLength(1);
  });

  it("never earns a 'lowest price of this flight' label", () => {
    const offer: CatalogueOffer = {
      ...offerFromItinerary(fresh, opts),
      priceCzk: 900,
      priceHistory: [
        { at: "2026-12-01T00:00:00Z", priceCzk: 1500, source: "scan", provider: "travelpayouts" },
        { at: "2026-12-02T00:00:00Z", priceCzk: 1400, source: "scan", provider: "travelpayouts" },
        { at: "2026-12-03T00:00:00Z", priceCzk: 900, source: "scan", provider: "travelpayouts" },
      ],
    };
    expect(itineraryInsight(offer)).toBeUndefined();
    expect(itineraryInsight({ ...offer, source: { ...offer.source, provider: "serpapi-explore" }, priceHistory: offer.priceHistory.map((o) => ({ ...o, provider: "serpapi-explore" as const })) })?.kind).toBe("itinerary-low");
  });

  it("never raises a watch price-drop alert", () => {
    const base = { ...offerFromItinerary(fresh, opts), expiresAt: "2026-12-30T00:00:00Z" };
    const state = addRule(EMPTY_WATCH_STATE, { kind: "destination", title: "Vilnius", criteria: defaultCriteria({ destination: { label: "Vilnius", codes: ["VNO"] }, targetPriceCzk: 3000 }) }, NOW).state;
    const first = runWatchCheck({ state, offers: [base], now: NOW });
    expect(first.newEvents.map((e) => e.kind)).toEqual(["new-match"]);
    const cheaper = { ...base, priceCzk: 700, lastCheckedAt: "2026-12-05T09:00:00Z", priceHistory: [...base.priceHistory, { at: "2026-12-05T09:00:00Z", priceCzk: 700, source: "scan" as const, provider: "travelpayouts" as const }] };
    const second = runWatchCheck({ state: first.state, offers: [cheaper], now: new Date("2026-12-05T12:00:00Z") });
    expect(second.newEvents.filter((e) => e.kind === "price-drop")).toEqual([]);
  });
});
