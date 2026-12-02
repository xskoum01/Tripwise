import { originGenitive } from "@/lib/format/czech";
import type { CatalogueOffer } from "./types";

/**
 * Client-side browsing of the catalogue (filters, sorting, featured picks).
 * Pure functions over already-loaded offers — no provider calls.
 */

export type CategoryFilter = "all" | "beach" | "city" | "weekend" | "warm" | "u2000" | "last";
export type BudgetFilter = "all" | "f2000" | "f3000" | "t10000" | "t15000";
export type DurationFilter = "all" | "wk" | "mid" | "long";
export type SortOrder = "new" | "price" | "soon";

export type BrowseFilters = {
  category: CategoryFilter;
  airport: string; // "all" or IATA
  period: string; // "all" or YYYY-MM
  budget: BudgetFilter;
  duration: DurationFilter;
  sort: SortOrder;
};

export const DEFAULT_FILTERS: BrowseFilters = { category: "all", airport: "all", period: "all", budget: "all", duration: "all", sort: "new" };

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

export function sortOffers(offers: CatalogueOffer[], sort: SortOrder): CatalogueOffer[] {
  const copy = [...offers];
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
  const used = new Set<string>();
  const picks: FeaturedPick[] = [];
  const take = (candidates: CatalogueOffer[], tag: (offer: CatalogueOffer) => string) => {
    const offer = candidates.find((o) => !used.has(o.destinationCode));
    if (!offer) return;
    used.add(offer.destinationCode);
    picks.push({ offer, tag: tag(offer) });
  };

  const perNight = (o: CatalogueOffer) => (o.totalTripEstimateCzk ?? o.priceCzk) / Math.max(1, o.nights);
  const withPhotoFirst = (list: CatalogueOffer[]) => [...list.filter((o) => hasPhoto(o.destinationCode)), ...list.filter((o) => !hasPhoto(o.destinationCode))];

  take(withPhotoFirst([...offers].sort((a, b) => perNight(a) - perNight(b))), () => "Nejlepší poměr cena / noc");

  const lastMinute = offers.filter((o) => daysUntil(o.departDate, now) <= LAST_MINUTE_DAYS).sort((a, b) => a.priceCzk - b.priceCzk);
  if (lastMinute.length > 0) take(withPhotoFirst(lastMinute), () => "Last minute");
  else take(withPhotoFirst([...offers].sort((a, b) => a.priceCzk - b.priceCzk)), () => "Nejlevnější letenka");

  const weekend = offers.filter((o) => o.nights <= 3).sort((a, b) => a.priceCzk - b.priceCzk);
  take(withPhotoFirst(weekend), (o) => `Víkend z ${originGenitive(o.origin)}`);
  if (picks.length < 3) take(withPhotoFirst([...offers].sort((a, b) => a.priceCzk - b.priceCzk)), () => "Nejlevnější letenka");

  return picks;
}
