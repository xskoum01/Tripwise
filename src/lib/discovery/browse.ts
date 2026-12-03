import { distanceFromOriginKm, getDestinationProfile } from "@/lib/destinations/profiles";
import { originGenitive } from "@/lib/format/czech";
import { pickRepresentative } from "@/lib/search/durationPolicy";
import type { CatalogueOffer } from "./types";

/**
 * Client-side browsing of the catalogue (filters, sorting, featured picks).
 * Pure functions over already-loaded offers — no provider calls.
 */

export type CategoryFilter = "all" | "beach" | "city" | "weekend" | "warm" | "u2000" | "last";
export type BudgetFilter = "all" | "f2000" | "f3000" | "t10000" | "t15000";
export type DurationFilter = "all" | "wk" | "mid" | "long";
export type SortOrder = "recommended" | "new" | "price" | "soon";

export type BrowseFilters = {
  category: CategoryFilter;
  airport: string; // "all" or IATA
  period: string; // "all" or YYYY-MM
  budget: BudgetFilter;
  duration: DurationFilter;
  sort: SortOrder;
};

export const DEFAULT_FILTERS: BrowseFilters = { category: "all", airport: "all", period: "all", budget: "all", duration: "all", sort: "recommended" };

export const CATEGORY_OPTIONS: Array<[CategoryFilter, string]> = [
  ["all", "Všechny výlety"],
  ["beach", "K moři"],
  ["city", "Města"],
  ["weekend", "Na víkend"],
  ["warm", "Za teplem"],
  ["u2000", "Letenky do 2 000 Kč"],
  ["last", "Last minute"],
];

export const BUDGET_OPTIONS: Array<[BudgetFilter, string]> = [
  ["all", "Bez omezení"],
  ["f2000", "Letenka do 2 000 Kč"],
  ["f3000", "Letenka do 3 000 Kč"],
  ["t10000", "Celý výlet do 10 000 Kč"],
  ["t15000", "Celý výlet do 15 000 Kč"],
];

export const DURATION_OPTIONS: Array<[DurationFilter, string]> = [
  ["all", "Libovolná"],
  ["wk", "Víkend (2–3 noci)"],
  ["mid", "4–5 nocí"],
  ["long", "Týden a víc"],
];

const WARM_THRESHOLD_C = 18;
const LAST_MINUTE_DAYS = 21;

function daysUntil(date: string, now: Date): number {
  return Math.round((new Date(`${date}T00:00:00Z`).getTime() - now.getTime()) / 86400000);
}

function matchesCategory(offer: CatalogueOffer, category: CategoryFilter, now: Date): boolean {
  switch (category) {
    case "beach":
      return offer.categories.includes("sea");
    case "city":
      return offer.categories.includes("city");
    case "weekend":
      return offer.nights <= 3;
    case "warm":
      return (offer.weather?.maxTempC ?? -Infinity) >= WARM_THRESHOLD_C;
    case "u2000":
      return offer.priceCzk < 2000;
    case "last":
      return daysUntil(offer.departDate, now) <= LAST_MINUTE_DAYS;
    default:
      return true;
  }
}

function matchesBudget(offer: CatalogueOffer, budget: BudgetFilter): boolean {
  const total = offer.totalTripEstimateCzk;
  switch (budget) {
    case "f2000":
      return offer.priceCzk <= 2000;
    case "f3000":
      return offer.priceCzk <= 3000;
    case "t10000":
      return total !== undefined && total <= 10000;
    case "t15000":
      return total !== undefined && total <= 15000;
    default:
      return true;
  }
}

function matchesDuration(offer: CatalogueOffer, duration: DurationFilter): boolean {
  switch (duration) {
    case "wk":
      return offer.nights >= 2 && offer.nights <= 3;
    case "mid":
      return offer.nights >= 4 && offer.nights <= 5;
    case "long":
      return offer.nights >= 6;
    default:
      return true;
  }
}

export function applyFilters(offers: CatalogueOffer[], filters: BrowseFilters, now: Date): CatalogueOffer[] {
  const filtered = offers.filter(
    (offer) =>
      matchesCategory(offer, filters.category, now) &&
      (filters.airport === "all" || offer.origin === filters.airport) &&
      (filters.period === "all" || offer.departDate.startsWith(filters.period)) &&
      matchesBudget(offer, filters.budget) &&
      matchesDuration(offer, filters.duration),
  );
  return sortOffers(filtered, filters.sort);
}

// ── Interest ranking ─────────────────────────────────────────────────────────
// A cheap flight is not automatically a good trip: Prague → Košice is cheap but
// rarely what people want to discover. Rank by destination appeal, distance
// and value; regional hops never get highlighted.

const MIN_HIGHLIGHT_DISTANCE_KM = 450;

/** Worth featuring as a trip (not a short regional hop or low-appeal destination). */
export function isHighlightWorthy(offer: CatalogueOffer): boolean {
  const { appeal } = getDestinationProfile(offer.destinationCode, { city: offer.city, country: offer.country });
  const distance = distanceFromOriginKm(offer.origin, offer.destinationCode);
  return appeal >= 2 && (distance === undefined || distance >= MIN_HIGHLIGHT_DISTANCE_KM);
}

export function interestScore(offer: CatalogueOffer): number {
  const { appeal } = getDestinationProfile(offer.destinationCode, { city: offer.city, country: offer.country });
  const distance = distanceFromOriginKm(offer.origin, offer.destinationCode);
  let score = appeal === 3 ? 50 : appeal === 2 ? 30 : 0;
  if (distance !== undefined) score += distance < MIN_HIGHLIGHT_DISTANCE_KM ? -30 : (Math.min(distance, 2500) / 2500) * 15;
  if (offer.categories.includes("sea") || offer.categories.includes("warm")) score += 8;
  if ((offer.weather?.maxTempC ?? 0) >= 18) score += 5;
  const perNight = (offer.totalTripEstimateCzk ?? offer.priceCzk) / Math.max(1, offer.nights);
  score += Math.max(0, Math.min(20, ((2500 - perNight) / 2500) * 20));
  return score;
}

export function sortOffers(offers: CatalogueOffer[], sort: SortOrder): CatalogueOffer[] {
  const copy = [...offers];
  if (sort === "recommended") return copy.sort((a, b) => interestScore(b) - interestScore(a) || a.priceCzk - b.priceCzk);
  if (sort === "price") return copy.sort((a, b) => a.priceCzk - b.priceCzk);
  if (sort === "soon") return copy.sort((a, b) => a.departDate.localeCompare(b.departDate));
  return copy.sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || b.lastCheckedAt.localeCompare(a.lastCheckedAt) || a.priceCzk - b.priceCzk);
}

/** Distinct departure airports and months present in the catalogue (for filter options). */
export function facetsOf(offers: CatalogueOffer[]): { airports: string[]; months: string[] } {
  const order = ["PRG", "BRQ", "PED", "OSR", "VIE", "BTS", "KTW"];
  const airports = [...new Set(offers.map((o) => o.origin))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const months = [...new Set(offers.map((o) => o.departDate.slice(0, 7)))].sort();
  return { airports, months };
}

export type FeaturedPick = { offer: CatalogueOffer; tag: string };

/**
 * Three "Úlovky týdne" picks, each a different destination, chosen by
 * transparent rules (tags say why an offer was picked).
 */
export function pickFeatured(offers: CatalogueOffer[], now: Date, hasPhoto: (code: string) => boolean): FeaturedPick[] {
  const worthy = offers.filter(isHighlightWorthy);
  const used = new Set<string>();
  const picks: FeaturedPick[] = [];
  const take = (candidates: CatalogueOffer[], tag: (offer: CatalogueOffer) => string) => {
    const offer = candidates.find((o) => !used.has(o.city));
    if (!offer) return;
    used.add(offer.city);
    picks.push({ offer, tag: tag(offer) });
  };
  const withPhotoFirst = (list: CatalogueOffer[]) => [...list.filter((o) => hasPhoto(o.destinationCode)), ...list.filter((o) => !hasPhoto(o.destinationCode))];
  const byPrice = (list: CatalogueOffer[]) => [...list].sort((a, b) => a.priceCzk - b.priceCzk);

  take(withPhotoFirst([...worthy].sort((a, b) => interestScore(b) - interestScore(a))), () => "Tip týdne");

  const lastMinute = byPrice(worthy.filter((o) => daysUntil(o.departDate, now) <= LAST_MINUTE_DAYS));
  if (lastMinute.some((o) => !used.has(o.city))) take(withPhotoFirst(lastMinute), () => "Last minute");
  else take(withPhotoFirst(byPrice(worthy)), () => "Nejlevnější letenka");

  take(withPhotoFirst(byPrice(worthy.filter((o) => o.nights <= 3))), (o) => `Víkend z ${originGenitive(o.origin)}`);
  if (picks.length < 3) take(withPhotoFirst(byPrice(worthy)), () => "Nejlevnější letenka");

  return picks.length === 3 ? picks : [];
}

export type DestinationGroup = { key: string; primary: CatalogueOffer; others: CatalogueOffer[] };

/**
 * One entry per destination (city + country), keeping the incoming order of
 * destinations: the cheapest date becomes the card, the rest are "další termíny".
 */
export function groupByDestination(offers: CatalogueOffer[], options: { priceFirst?: boolean } = {}): DestinationGroup[] {
  const groups = new Map<string, DestinationGroup>();
  for (const offer of offers) {
    const key = `${offer.city}|${offer.country}`;
    const group = groups.get(key);
    if (group) group.others.push(offer);
    else groups.set(key, { key, primary: offer, others: [] });
  }
  // The card headlines the cheapest date — unless that is an impractically
  // short/long stay and a well-suited date costs at most ~10 % more (see
  // pickRepresentative). The other dates are listed chronologically.
  return [...groups.values()].map((group) => {
    const all = [group.primary, ...group.others];
    const primary = options.priceFirst ? all.reduce((best, offer) => (offer.priceCzk < best.priceCzk ? offer : best)) : pickRepresentative(all);
    const others = all.filter((offer) => offer !== primary).sort((a, b) => a.departDate.localeCompare(b.departDate) || a.priceCzk - b.priceCzk);
    return { key: group.key, primary, others };
  });
}

const COMPLETENESS_ORDER = { complete: 0, "outbound-only": 1, "price-only": 2 } as const;

/**
 * All known dates for the destination of `offer` (same city + country), one
 * row per departure airport + date pair: the cheapest observation wins, and a
 * complete itinerary wins over a partial one at the same price. Sorted by date.
 */
export function datesForDestination(offers: CatalogueOffer[], offer: CatalogueOffer): CatalogueOffer[] {
  const best = new Map<string, CatalogueOffer>();
  for (const candidate of [offer, ...offers]) {
    if (candidate.city !== offer.city || candidate.country !== offer.country) continue;
    const key = `${candidate.origin}|${candidate.departDate}|${candidate.returnDate}`;
    const current = best.get(key);
    const rank = (o: CatalogueOffer) => COMPLETENESS_ORDER[o.flight.completeness ?? "complete"];
    if (current?.id === offer.id) continue; // the date the user is looking at always keeps its row
    if (!current || candidate.id === offer.id || candidate.priceCzk < current.priceCzk || (candidate.priceCzk === current.priceCzk && rank(candidate) < rank(current))) {
      best.set(key, candidate);
    }
  }
  return [...best.values()].sort((a, b) => a.departDate.localeCompare(b.departDate) || a.priceCzk - b.priceCzk);
}
