import { freshnessOf } from "@/lib/discovery/catalogue";
import { isSupplementaryProvider } from "@/lib/discovery/sourcePolicy";
import type { CatalogueOffer, PriceObservation } from "@/lib/discovery/types";
import { formatCzk, formatDayShort, originName } from "@/lib/format/czech";
import { summarize, type PriceSummary } from "./priceStats";

/**
 * Price intelligence over *recorded* catalogue observations (pure, no I/O).
 *
 * A cheap fare is not automatically a good deal: Prague → Milan for 900 Kč can
 * be ordinary while Pardubice → Alicante for 1 200 Kč is not. An offer is
 * therefore compared only with comparable offers Tripwise has actually seen:
 *
 *   1. route-period — same departure + arrival airport, departure within
 *      ±31 days, same stay bucket and flight product;
 *   2. route        — same route and product across every observed period
 *      (lower confidence: seasons are mixed, so only "cheapest recorded" is said);
 *   3. region       — same destination from any of our departure airports
 *      (lowest confidence, stricter thresholds);
 *   4. none         — not enough evidence: the price is shown without a label.
 *
 * Exact-itinerary history (the same flight re-checked over time) is a separate
 * concept: only observations of that itinerary from the same provider count,
 * so an indicative Explore price later upgraded to a Google Flights itinerary
 * is never read as a price drop.
 *
 * Never: a hardcoded "market price", a percentage discount, or a claim about
 * the whole market. Labels say what Tripwise recorded and on what basis.
 */

export type ReferenceLevel = "route-period" | "route" | "region";
export type Confidence = "high" | "medium" | "low";
export type PriceLabelKind = "exceptional" | "route-low" | "below-usual" | "region-value" | "itinerary-low";

export type PriceInsight = {
  kind: PriceLabelKind;
  /** Short consumer label (Czech). */
  title: string;
  /** One sentence naming the comparison basis (Czech). */
  detail: string;
  confidence: Confidence;
  level: ReferenceLevel | "itinerary";
  reference: Pick<PriceSummary, "count" | "min" | "median">;
};

export type ReferenceAssessment = {
  level: ReferenceLevel | "none";
  summary?: PriceSummary;
  confidence?: Confidence;
};

// ── Evidence thresholds (documented in docs/SEARCH_INTELLIGENCE.md) ──────────
/** Other distinct trips needed before a route-level comparison is made. */
export const MIN_ROUTE_TRIPS = 5;
/** Region comparisons need more trips and several departure airports. */
export const MIN_REGION_TRIPS = 8;
export const MIN_REGION_ORIGINS = 3;
/** Observations older than this are not a reference any more. */
export const REFERENCE_MAX_AGE_DAYS = 45;
export const PERIOD_WINDOW_DAYS = 31;
/** "Pod obvyklou cenou": at most this share of the reference median and within the cheapest quarter. */
export const BELOW_USUAL_RATIO = 0.85;
/** "Mimořádná příležitost": far below the median and below every other trip, with a larger sample. */
export const EXCEPTIONAL_RATIO = 0.65;
export const MIN_EXCEPTIONAL_TRIPS = 8;
/** "Nejnižší zaznamenaná cena na trase" must also be clearly below the median (not 1 Kč under a cluster). */
export const ROUTE_LOW_RATIO = 0.9;
export const REGION_VALUE_RATIO = 0.75;
/** Exact itinerary: at least this many like-for-like checks on two different days, current ≥ 3 % under the previous low. */
export const MIN_ITINERARY_OBSERVATIONS = 3;
export const ITINERARY_LOW_RATIO = 0.97;

const DAY_MS = 86_400_000;

type StayBucket = "short" | "mid" | "week" | "long";
export function stayBucket(nights: number): StayBucket {
  if (nights <= 3) return "short";
  if (nights <= 6) return "mid";
  if (nights <= 13) return "week";
  return "long";
}

/** Comparable flight product: direct vs. with connections, and checked baggage included or not. */
export function productKey(offer: Pick<CatalogueOffer, "flight">): string {
  const checked = (offer.flight.baggageIncluded ?? []).some((bag) => /checked|odbav|23\s?kg|20\s?kg/i.test(bag));
  return `${offer.flight.direct ? "direct" : "connecting"}|${checked ? "checked" : "basic"}`;
}

const tripKey = (o: CatalogueOffer) => `${o.origin}|${o.destinationCode}|${o.departDate}|${o.returnDate}|${productKey(o)}`;
const destinationKey = (o: Pick<CatalogueOffer, "city" | "country">) => `${o.city}|${o.country}`;

/**
 * One reference point per distinct trip (route + dates + product): its
 * cheapest current price. Repeated checks or cached copies of the same trip
 * never add weight; flight variants of one date count once.
 */
export function referencePoints(pool: CatalogueOffer[], now: Date): CatalogueOffer[] {
  const cutoff = now.getTime() - REFERENCE_MAX_AGE_DAYS * DAY_MS;
  const byTrip = new Map<string, CatalogueOffer>();
  for (const offer of pool) {
    if (!(offer.priceCzk > 0) || Date.parse(offer.lastCheckedAt) < cutoff) continue;
    const key = tripKey(offer);
    const seen = byTrip.get(key);
    if (!seen || offer.priceCzk < seen.priceCzk) byTrip.set(key, offer);
  }
  return [...byTrip.values()];
}

function comparable(offer: CatalogueOffer, candidate: CatalogueOffer): boolean {
  return candidate.departDate + candidate.returnDate !== offer.departDate + offer.returnDate && stayBucket(candidate.nights) === stayBucket(offer.nights) && productKey(candidate) === productKey(offer);
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;

/** The most specific reference group with enough evidence (the offer's own trip is never part of it). */
export function assessReference(offer: CatalogueOffer, points: CatalogueOffer[]): ReferenceAssessment {
  const route = points.filter((p) => p.origin === offer.origin && p.destinationCode === offer.destinationCode && comparable(offer, p));
  const period = route.filter((p) => daysApart(p.departDate, offer.departDate) <= PERIOD_WINDOW_DAYS);
  if (period.length >= MIN_ROUTE_TRIPS) {
    return { level: "route-period", summary: summarize(period.map((p) => p.priceCzk)), confidence: period.length >= MIN_EXCEPTIONAL_TRIPS ? "high" : "medium" };
  }
  if (route.length >= MIN_ROUTE_TRIPS) return { level: "route", summary: summarize(route.map((p) => p.priceCzk)), confidence: "medium" };
  const region = points.filter((p) => destinationKey(p) === destinationKey(offer) && comparable(offer, p) && !(p.origin === offer.origin && p.departDate === offer.departDate && p.returnDate === offer.returnDate));
  if (region.length >= MIN_REGION_TRIPS && new Set(region.map((p) => p.origin)).size >= MIN_REGION_ORIGINS) {
    return { level: "region", summary: summarize(region.map((p) => p.priceCzk)), confidence: "low" };
  }
  return { level: "none" };
}

function basis(offer: CatalogueOffer, level: ReferenceLevel, count: number): string {
  const stay = stayLabel(stayBucket(offer.nights));
  const product = offer.flight.direct ? "přímé lety" : "lety s přestupem";
  if (level === "region") return `${count} jiných termínů do destinace ${offer.city} z našich letišť (${stay}, ${product})`;
  const period = level === "route-period" ? ` s odletem do měsíce od ${formatDayShort(offer.departDate)}` : "";
  return `${count} jiných termínů na trase ${originName(offer.origin)} → ${offer.city}${period} (${stay}, ${product})`;
}

function stayLabel(bucket: StayBucket): string {
  return { short: "1–3 noci", mid: "4–6 nocí", week: "7–13 nocí", long: "14+ nocí" }[bucket];
}

/** Route / region label for one offer, or undefined when the evidence does not support one. */
export function referenceInsight(offer: CatalogueOffer, assessment: ReferenceAssessment): PriceInsight | undefined {
  const { summary, level, confidence } = assessment;
  if (!summary || level === "none" || !confidence) return undefined;
  const price = offer.priceCzk;
  const reference = { count: summary.count, min: summary.min, median: summary.median };
  const comparedWith = basis(offer, level, summary.count);
  const below = formatCzk(summary.median - price);
  if (level === "region") {
    if (price <= summary.median * REGION_VALUE_RATIO && price <= summary.p25) {
      return { kind: "region-value", title: "Výhodná cena", detail: `O ${below} pod mediánem ${comparedWith}, které jsme zaznamenali (${formatCzk(summary.median)}).`, confidence, level, reference };
    }
    return undefined;
  }
  // Across seasons (route level) only the plain fact "cheapest recorded" is
  // claimed: a January fare is not "below the usual price" of July fares.
  if (level === "route-period" && summary.count >= MIN_EXCEPTIONAL_TRIPS && price < summary.min && price <= summary.median * EXCEPTIONAL_RATIO) {
    return { kind: "exceptional", title: "Mimořádná příležitost", detail: `Levnější než všech ${comparedWith}, které jsme zaznamenali — medián ${formatCzk(summary.median)}.`, confidence, level, reference };
  }
  if (price < summary.min && price <= summary.median * ROUTE_LOW_RATIO) {
    return { kind: "route-low", title: "Nejnižší zaznamenaná cena", detail: `Nejlevnější z ${summary.count + 1} termínů, které jsme na této trase zaznamenali; ostatní od ${formatCzk(summary.min)}, medián ${formatCzk(summary.median)}.`, confidence, level, reference };
  }
  if (level === "route-period" && price <= summary.median * BELOW_USUAL_RATIO && price <= summary.p25) {
    return { kind: "below-usual", title: "Pod obvyklou cenou", detail: `O ${below} pod mediánem ${comparedWith}, které jsme zaznamenali (${formatCzk(summary.median)}).`, confidence, level, reference };
  }
  return undefined;
}

/**
 * Like-for-like history of one itinerary: same provider, consecutive repeats
 * of one price collapsed (a re-served cached answer is not a new data point).
 * Observations recorded before provenance was stored are left out — their
 * provider is unknown.
 */
export function itineraryObservations(offer: CatalogueOffer): PriceObservation[] {
  const own = offer.priceHistory.filter((o) => o.provider === offer.source.provider && o.priceCzk > 0);
  return own.filter((o, i) => i === 0 || o.priceCzk !== own[i - 1].priceCzk);
}

export function itineraryInsight(offer: CatalogueOffer): PriceInsight | undefined {
  // Cached third-party fares (Travelpayouts) re-served over days are not re-checks of a flight.
  if (isSupplementaryProvider(offer.source.provider)) return undefined;
  const history = itineraryObservations(offer);
  const current = history[history.length - 1];
  if (!current || history.length < MIN_ITINERARY_OBSERVATIONS || current.priceCzk !== offer.priceCzk) return undefined;
  const earlier = history.slice(0, -1);
  if (new Set(history.map((o) => o.at.slice(0, 10))).size < 2) return undefined;
  const previousLow = Math.min(...earlier.map((o) => o.priceCzk));
  if (current.priceCzk > previousLow * ITINERARY_LOW_RATIO) return undefined;
  return {
    kind: "itinerary-low",
    title: "Nejnižší cena tohoto letu",
    detail: `Nejnižší z ${history.length} kontrol stejného letu od ${formatDayShort(history[0].at.slice(0, 10))}; dosud nejníž ${formatCzk(previousLow)}.`,
    confidence: history.length >= 5 ? "high" : "medium",
    level: "itinerary",
    reference: { count: earlier.length, min: previousLow, median: summarize(earlier.map((o) => o.priceCzk))?.median ?? previousLow },
  };
}

const LABEL_ORDER: PriceLabelKind[] = ["exceptional", "route-low", "itinerary-low", "below-usual", "region-value"];

/**
 * Supported price labels for each offer (strongest first). Only offers whose
 * price is fresh or aging get one: a two-day-old price is shown, not praised.
 * `pool` should contain every stored observation (expired offers included —
 * they are real past prices); `offers` are the ones being displayed.
 */
export function priceInsightsFor(offers: CatalogueOffer[], pool: CatalogueOffer[], now: Date): Record<string, PriceInsight[]> {
  const points = referencePoints(pool, now);
  const result: Record<string, PriceInsight[]> = {};
  for (const offer of offers) {
    const freshness = freshnessOf(offer, now);
    if (freshness !== "fresh" && freshness !== "aging") continue;
    const insights = [referenceInsight(offer, assessReference(offer, points)), itineraryInsight(offer)].filter((i): i is PriceInsight => Boolean(i));
    if (insights.length > 0) result[offer.id] = insights.sort((a, b) => LABEL_ORDER.indexOf(a.kind) - LABEL_ORDER.indexOf(b.kind));
  }
  return result;
}

export const PRICE_CONFIDENCE_LABEL: Record<Confidence, string> = { high: "spolehlivé srovnání", medium: "orientační srovnání", low: "hrubé srovnání" };
