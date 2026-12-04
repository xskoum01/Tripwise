import type { CatalogueOffer, PriceObservation } from "@/lib/discovery/types";
import type { FlightSegment, OriginAirport, ProviderName } from "@/lib/search/types";

/** Deterministic synthetic catalogue offers for intelligence tests and benchmarks (no real availability claimed). */

export const NOW = new Date("2026-12-04T12:00:00Z");
export const CHECKED = "2026-12-04T09:00:00Z";

const CITIES: Record<string, { city: string; country: string }> = {
  ALC: { city: "Alicante", country: "Španělsko" },
  MXP: { city: "Milán", country: "Itálie" },
  BGY: { city: "Milán", country: "Itálie" },
  BCN: { city: "Barcelona", country: "Španělsko" },
  FCO: { city: "Řím", country: "Itálie" },
  CIA: { city: "Řím", country: "Itálie" },
  CMB: { city: "Kolombo", country: "Srí Lanka" },
  KRK: { city: "Krakov", country: "Polsko" },
  AGP: { city: "Málaga", country: "Španělsko" },
  LIS: { city: "Lisabon", country: "Portugalsko" },
};

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function seg(origin: string, destination: string, dep: string, arr: string, flightNumber = "XX1"): FlightSegment {
  return { origin, destination, departureDateTime: dep, arrivalDateTime: arr, flightNumber };
}

let seq = 0;

export type OfferSpec = {
  origin?: OriginAirport;
  dest?: string;
  depart?: string;
  nights?: number;
  price: number;
  direct?: boolean;
  baggage?: string[];
  provider?: ProviderName;
  /** Outbound departure / arrival and return departure times (HH:MM). */
  times?: { out: string; arr: string; back: string; backArr?: string };
  history?: PriceObservation[];
  lastCheckedAt?: string;
  airline?: string;
  id?: string;
};

export function offer(spec: OfferSpec): CatalogueOffer {
  seq += 1;
  const origin = spec.origin ?? "PRG";
  const dest = spec.dest ?? "ALC";
  const depart = spec.depart ?? "2027-01-20";
  const nights = spec.nights ?? 4;
  const ret = addDays(depart, nights);
  const t = spec.times;
  const place = CITIES[dest] ?? { city: dest, country: "Neznámo" };
  const checked = spec.lastCheckedAt ?? CHECKED;
  const provider = spec.provider ?? "ryanair-unofficial";
  return {
    id: spec.id ?? `${origin}-${dest}-${depart}-${ret}-${seq}`.toLowerCase(),
    origin,
    originCity: origin,
    destinationCode: dest,
    city: place.city,
    country: place.country,
    categories: ["city"],
    departDate: depart,
    returnDate: ret,
    nights,
    priceCzk: spec.price,
    flight: {
      airline: spec.airline ?? "Ryanair",
      direct: spec.direct ?? true,
      outbound: t ? [seg(origin, dest, `${depart}T${t.out}:00`, `${depart}T${t.arr}:00`)] : [],
      inbound: t ? [seg(dest, origin, `${ret}T${t.back}:00`, `${ret}T${t.backArr ?? t.back}:00`)] : [],
      departureTime: t?.out ?? "",
      returnTime: t?.back ?? "",
      baggageIncluded: spec.baggage ?? ["backpack"],
      completeness: t ? "complete" : "price-only",
    },
    source: { provider, sourceName: provider, availabilityStatus: "indicative", priceStatus: "estimated", url: "https://example.test", linkType: "search", warnings: [] },
    discoveredVia: ["scan"],
    firstSeenAt: spec.history?.[0]?.at ?? checked,
    lastCheckedAt: checked,
    expiresAt: new Date(Date.parse(checked) + 72 * 3_600_000).toISOString(),
    priceHistory: spec.history ?? [{ at: checked, priceCzk: spec.price, source: "scan", provider }],
  };
}

/** `count` other dates on the same route around `depart` (one per day offset), prices from the list. */
export function routeDates(base: Omit<OfferSpec, "price" | "depart"> & { depart: string }, prices: number[], step = 3): CatalogueOffer[] {
  return prices.map((price, i) => offer({ ...base, depart: addDays(base.depart, (i + 1) * step * (i % 2 === 0 ? 1 : -1)), price }));
}

export const obs = (at: string, priceCzk: number, provider: ProviderName = "ryanair-unofficial"): PriceObservation => ({ at, priceCzk, source: "scan", provider });
