import { describe, expect, it } from "vitest";
import { offerFromItinerary } from "@/lib/discovery/offerFactory";
import type { ItineraryOption } from "@/lib/search/types";
import { isPartyTotal, perPersonAmount, providerPrice } from "../providerPrice";

describe("provider price provenance", () => {
  it("keeps the provider amount and splits it only when the party size is known", () => {
    const party = providerPrice(7258, "CZK", 2);
    expect(party).toEqual({ amount: 7258, currency: "CZK", passengers: 2 });
    expect(perPersonAmount(party)).toBe(3629);
    expect(isPartyTotal(party)).toBe(true);
    expect(perPersonAmount(providerPrice(1800, "CZK", 1))).toBe(1800);
  });

  it("never guesses the basis of a legacy record without passengers", () => {
    const legacy = { amount: 7258, currency: "CZK" };
    expect(perPersonAmount(legacy)).toBeUndefined();
    expect(isPartyTotal(legacy)).toBe(false);
  });

  it("catalogue offers keep the provider record; the per-person fallback covers one traveller", () => {
    const base = { origin: "PRG", destinationAirportCode: "FCO", destination: "Řím", country: "Itálie", dates: { depart: "2027-02-04", return: "2027-02-08" }, nights: 4, priceCzk: 3629, totalPrice: 3629, currency: "CZK", provider: "serpapi-flights" } as unknown as ItineraryOption;
    const now = new Date("2026-12-04T12:00:00Z");
    const withRecord = offerFromItinerary({ ...base, originalPrice: providerPrice(7258, "CZK", 2) }, { now, source: "search", ttlHours: 24 });
    expect(withRecord.priceCzk).toBe(3629);
    expect(withRecord.originalPrice).toEqual({ amount: 7258, currency: "CZK", passengers: 2 });
    const fallback = offerFromItinerary(base, { now, source: "search", ttlHours: 24 });
    expect(fallback.originalPrice).toEqual({ amount: 3629, currency: "CZK", passengers: 1 });
  });
});
