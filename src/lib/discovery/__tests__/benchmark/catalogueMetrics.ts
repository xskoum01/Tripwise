import { flightVariantsFor, groupByDestination, isHighlightWorthy, pickFeatured, sortOffers } from "@/lib/discovery/browse";
import { activeOffers } from "@/lib/discovery/catalogue";
import { isExoticOffer, isLongHaulOffer, regionOfOffer } from "@/lib/discovery/geography";
import { withCurrentDisplay } from "@/lib/discovery/offerFactory";
import { DEFAULT_EXCLUDED_ROUTES, withRelevantRoutes } from "@/lib/discovery/routeRelevance";
import type { CatalogueOffer, CatalogueState } from "@/lib/discovery/types";
import { distanceFromOriginKm } from "@/lib/destinations/profiles";
import { variantMetrics } from "@/lib/flights/variantPolicy";

/**
 * Catalogue intelligence metrics: what the Objevuj page makes of a frozen
 * catalogue (same functions, same order as the page — no provider calls).
 *
 * Recommendation rubric (documented, rule-based, no invented scores). A
 * destination card's headline trip is "sensible to book" when all hold:
 *  R1  at least 2 nights (a one-night trip is a day trip with a hotel)
 *  R3  no overnight layover when the same destination has a trip without one
 *      that costs at most 15 % / 500 Kč more
 *  R4  known usable time at the destination ≥ 24 h per night minus 14 h
 *      (unknown times pass — they lower confidence, they do not invalidate)
 *  R5  a long-haul trip has at least the practical minimum of nights
 *
 * Regional headlines (< 450 km) are reported, not failed: there is no
 * universal minimum distance (Vienna → Venice is a legitimate flight), only the
 * explicit route-relevance list.
 */

export type RubricId = "R1" | "R3" | "R4" | "R5";

export type CatalogueMetrics = {
  offers: number;
  active: number;
  hiddenByRouteRelevance: number;
  validItineraryRate: number;
  invalid: Array<{ id: string; reason: string }>;
  duplicateRate: number;
  duplicates: Array<{ ids: string[]; reason: string }>;
  shownDestinations: number;
  uniqueCountries: number;
  airportCoverage: Record<string, number>;
  regions: Record<string, number>;
  longHaulShare: number;
  headlineNights: Record<string, number>;
  repeatFrequency: { maxOffersPerDestination: number; top: Array<[string, number]> };
  alternativeCoverage: { destinationsWithMoreDates: number; tripsWithVariants: number };
  rubric: { headlines: number; sensible: number; rate: number; failures: Array<{ id: string; rule: RubricId; detail: string }> };
  regionalHeadlines: Array<{ id: string; km: number }>;
  featured: Array<{ id: string; tag: string }>;
  /** Destinations under the "Exotika" category of the catalogue. */
  exoticDestinations: number;
  highlightWorthyDestinations: number;
};

const ts = (value: string) => new Date(`${value}Z`).getTime();

function countBy<T>(values: T[], key: (value: T) => string): Record<string, number> {
  return values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [key(v)]: (acc[key(v)] ?? 0) + 1 }), {});
}

function nightsBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** Internal consistency of one stored offer (data correctness, not taste). */
export function invalidReason(offer: CatalogueOffer): string | undefined {
  if (!(offer.priceCzk > 0)) return "cena chybí nebo je nulová";
  if (nightsBetween(offer.departDate, offer.returnDate) !== offer.nights) return "počet nocí neodpovídá datům";
  const { outbound, inbound } = offer.flight;
  if (outbound.length > 0 && outbound[0].departureDateTime.slice(0, 10) !== offer.departDate) return "odlet tam neodpovídá datu";
  if (inbound.length > 0 && inbound[0].departureDateTime.slice(0, 10) !== offer.returnDate) return "odlet zpět neodpovídá datu";
  const segments = [...outbound, ...inbound];
  for (let i = 1; i < segments.length; i++) if (ts(segments[i].departureDateTime) < ts(segments[i - 1].departureDateTime)) return "segmenty nejdou po sobě";
  if (offer.flight.direct && (outbound.length > 1 || inbound.length > 1)) return "označeno jako přímý let, ale má přestup";
  if (offer.costEstimate && offer.costEstimate.flightPriceCzk !== offer.priceCzk) return "odhad nákladů počítá s jinou cenou letenky";
  return undefined;
}

function tripKey(offer: CatalogueOffer): string {
  return `${offer.origin}|${offer.destinationCode}|${offer.departDate}|${offer.returnDate}`;
}

function itinerarySignature(offer: CatalogueOffer): string | undefined {
  const seg = (s: { departureDateTime: string; origin: string; destination: string }) => `${s.origin}${s.destination}${s.departureDateTime.slice(0, 16)}`;
  if (offer.flight.outbound.length === 0) return undefined;
  return [...offer.flight.outbound, ...offer.flight.inbound].map(seg).join(">");
}

/** The same trip stored twice: identical known itinerary, or the same price and airlines under two ids. */
export function findDuplicates(offers: CatalogueOffer[]): Array<{ ids: string[]; reason: string }> {
  const byTrip = new Map<string, CatalogueOffer[]>();
  for (const offer of offers) byTrip.set(tripKey(offer), [...(byTrip.get(tripKey(offer)) ?? []), offer]);
  const out: Array<{ ids: string[]; reason: string }> = [];
  const airlines = (o: CatalogueOffer) => o.flight.airline.toLowerCase().split(/\s*(?:\+|,|\band\b|\ba\b)\s*/).filter(Boolean).sort().join("+");
  for (const group of byTrip.values()) {
    if (group.length < 2) continue;
    const seen = new Map<string, string>();
    for (const offer of group) {
      const sig = itinerarySignature(offer);
      const key = sig ?? `price:${offer.priceCzk}:${airlines(offer)}`;
      const altKey = `price:${offer.priceCzk}:${airlines(offer)}`;
      const match = seen.get(key) ?? seen.get(altKey);
      if (match) out.push({ ids: [match, offer.id], reason: sig && seen.has(key) ? "stejný itinerář" : "stejná cena a dopravci" });
      else {
        seen.set(key, offer.id);
        seen.set(altKey, offer.id);
      }
    }
  }
  return out;
}

function usableHours(offer: CatalogueOffer): number | undefined {
  const { outbound, inbound } = offer.flight;
  if (outbound.length === 0 || inbound.length === 0) return undefined;
  return (ts(inbound[0].departureDateTime) - ts(outbound[outbound.length - 1].arrivalDateTime)) / 3600000;
}

function hasOvernightLayover(offer: CatalogueOffer): boolean {
  return variantMetrics({ priceCzk: offer.priceCzk, outbound: offer.flight.outbound, inbound: offer.flight.inbound }).overnight;
}

export function rubricFailures(primary: CatalogueOffer, sameDestination: CatalogueOffer[]): Array<{ rule: RubricId; detail: string }> {
  const failures: Array<{ rule: RubricId; detail: string }> = [];
  if (primary.nights < 2) failures.push({ rule: "R1", detail: `${primary.nights} noc` });
  if (hasOvernightLayover(primary)) {
    const limit = Math.min(primary.priceCzk * 1.15, primary.priceCzk + 500);
    const better = sameDestination.find((o) => o !== primary && o.flight.outbound.length > 0 && o.flight.inbound.length > 0 && !hasOvernightLayover(o) && o.priceCzk <= limit);
    if (better) failures.push({ rule: "R3", detail: `${better.id} za ${better.priceCzk} Kč` });
  }
  const hours = usableHours(primary);
  if (hours !== undefined && hours < primary.nights * 24 - 14) failures.push({ rule: "R4", detail: `${Math.round(hours)} h na místě` });
  if (isLongHaulOffer(primary) && !isHighlightWorthy(primary) && primary.nights < 7) failures.push({ rule: "R5", detail: `${primary.nights} nocí` });
  return failures;
}

export function catalogueMetrics(state: CatalogueState, now: Date, hasPhoto: (code: string) => boolean = () => true): CatalogueMetrics {
  // Exactly as getCatalogueSnapshot: active → route relevance → current display metadata.
  const active = activeOffers(state, now);
  const shown = withRelevantRoutes(active, DEFAULT_EXCLUDED_ROUTES).map(withCurrentDisplay);
  // The Objevuj grid: default sort "Doporučené", one card per destination.
  const groups = groupByDestination(sortOffers(shown, "recommended"));
  const primaries = groups.map((g) => g.primary);
  const invalid = active.map((o) => ({ id: o.id, reason: invalidReason(o) })).filter((x): x is { id: string; reason: string } => Boolean(x.reason));
  const duplicates = findDuplicates(active);
  const perDestination = countBy(shown, (o) => `${o.city}|${o.country}`);
  const failures = groups.flatMap((g) => rubricFailures(g.primary, [g.primary, ...g.others, ...shown.filter((o) => o.city === g.primary.city && o.country === g.primary.country)]).map((f) => ({ id: g.primary.id, ...f })));
  const failedIds = new Set(failures.map((f) => f.id));
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    offers: state.offers.length,
    active: active.length,
    hiddenByRouteRelevance: active.length - shown.length,
    validItineraryRate: round((active.length - invalid.length) / Math.max(1, active.length)),
    invalid,
    duplicateRate: round(duplicates.length / Math.max(1, active.length)),
    duplicates,
    shownDestinations: groups.length,
    uniqueCountries: new Set(shown.map((o) => o.country)).size,
    airportCoverage: countBy(shown, (o) => o.origin),
    regions: countBy(primaries, (o) => regionOfOffer(o) ?? "neznámý"),
    longHaulShare: round(primaries.filter((o) => isLongHaulOffer(o)).length / Math.max(1, primaries.length)),
    headlineNights: countBy(primaries, (o) => String(o.nights)),
    repeatFrequency: {
      maxOffersPerDestination: Math.max(0, ...Object.values(perDestination)),
      top: Object.entries(perDestination)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5),
    },
    alternativeCoverage: {
      destinationsWithMoreDates: groups.filter((g) => g.others.length > 0).length,
      tripsWithVariants: primaries.filter((o) => flightVariantsFor(shown, o).length > 1).length,
    },
    rubric: { headlines: primaries.length, sensible: primaries.length - failedIds.size, rate: round((primaries.length - failedIds.size) / Math.max(1, primaries.length)), failures },
    regionalHeadlines: primaries
      .map((o) => ({ id: o.id, km: Math.round(distanceFromOriginKm(o.origin, o.destinationCode) ?? Infinity) }))
      .filter((x) => x.km < 450),
    featured: pickFeatured(shown, now, hasPhoto).map((p) => ({ id: p.offer.id, tag: p.tag })),
    exoticDestinations: groupByDestination(shown.filter(isExoticOffer)).length,
    highlightWorthyDestinations: new Set(shown.filter(isHighlightWorthy).map((o) => `${o.city}|${o.country}`)).size,
  };
}
