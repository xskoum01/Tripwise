import { getDestinationProfile } from "@/lib/destinations/profiles";
import { daysBetween } from "./dates";
import { routeGeometry, type CoordinateLookup } from "./geo";
import type { EurotripStyle } from "./defaults";
import { styleScore } from "./style";
import type { EurotripCard, EurotripItinerary, EurotripLeg, EurotripMetrics, EurotripRole, Stay } from "./types";

/**
 * Route metrics, scores and the three result roles:
 *   Doporučený       — best balanced score (see `balancedScores`)
 *   Nejlevnější      — lowest sum of flight prices
 *   Nejlepší zážitek — highest appeal + diversity within +25 % of the cheapest price per destination
 * Every card is a different route (stop sequence); one card may carry several roles.
 */

export const EXPERIENCE_PRICE_TOLERANCE = 0.25;

export function computeMetrics(legs: EurotripLeg[], stays: Stay[], costs: { flightTotalCzk: number; estimatedTotalCzk: number }, lookup: CoordinateLookup): EurotripMetrics {
  const countries = new Set(stays.map((s) => s.country)).size;
  const appeals = stays.map((s) => getDestinationProfile(s.code, { city: s.city }).appeal);
  const appeal = appeals.length ? (appeals.reduce((a, b) => a + b, 0) / appeals.length - 1) / 2 : 0;
  const nights = stays.map((s) => s.nights);
  const totalStay = nights.reduce((a, b) => a + b, 0);
  const stayBalance = totalStay > 0 && nights.length > 1 ? 1 - (Math.max(...nights) - Math.min(...nights)) / totalStay : 1;
  const durations = legs.map((l) => l.durationMin);
  const travelMinutes = durations.every((d) => typeof d === "number") ? (durations as number[]).reduce((a, b) => a + b, 0) : undefined;
  const knownStops = legs.filter((l) => typeof l.stops === "number");
  const directShare = knownStops.length ? knownStops.filter((l) => l.stops === 0).length / legs.length : 0;
  const geometry = routeGeometry([legs[0].from, ...legs.map((l) => l.to)], lookup);
  return {
    flightTotalCzk: costs.flightTotalCzk,
    estimatedTotalCzk: costs.estimatedTotalCzk,
    countries,
    flights: legs.length,
    totalNights: daysBetween(legs[0].date, legs[legs.length - 1].date),
    travelMinutes,
    directShare,
    appeal,
    stayBalance,
    geoEfficiency: geometry?.efficiency ?? 0.5,
    routeKm: geometry?.km,
    returnToOrigin: legs[legs.length - 1].to === legs[0].from,
  };
}

function normalizeLowIsGood(value: number, min: number, max: number): number {
  return max === min ? 1 : 1 - (value - min) / (max - min);
}

export type RankingOptions = { preferDirect: boolean; style?: EurotripStyle };

/** Nights at a stop below this feel rushed (only matters when the user allows shorter stays). */
const COMFORTABLE_STAY_NIGHTS = 2;

/**
 * Balanced score relative to the other candidates. Routes of different
 * lengths compete fairly: the ticket total, the price per destination and the
 * whole-trip cost per night pull in different directions, and the number of
 * destinations itself earns nothing.
 *
 *   0.18 ticket total            0.10 price per destination   0.10 trip cost per night
 *   0.13 appeal                  0.07 country diversity       0.08 stay quality
 *   0.06 travel time per flight  0.07–0.15 direct flights      0.10 geography
 *   0.05 return airport          0.07 travel style (when chosen)
 */
export function balancedScores(items: EurotripItinerary[], options: RankingOptions): Map<string, number> {
  const relative = (values: number[]) => {
    const finite = values.filter(Number.isFinite);
    const [min, max] = finite.length ? [Math.min(...finite), Math.max(...finite)] : [0, 0];
    return (value: number) => (Number.isFinite(value) ? normalizeLowIsGood(value, min, max) : 0.5);
  };
  const total = relative(items.map((i) => i.metrics.flightTotalCzk));
  const perStop = relative(items.map((i) => i.metrics.flightTotalCzk / Math.max(1, i.stays.length)));
  const perNight = relative(items.map((i) => i.metrics.estimatedTotalCzk / Math.max(1, i.metrics.totalNights)));
  const travel = relative(items.map((i) => (i.metrics.travelMinutes === undefined ? Number.NaN : i.metrics.travelMinutes / i.metrics.flights)));
  const comfortWeight = options.preferDirect ? 0.15 : 0.07;
  const style = options.style ?? "any";
  const scores = new Map<string, number>();
  for (const item of items) {
    const m = item.metrics;
    const diversity = m.countries / Math.max(1, item.stays.length);
    const rushed = item.stays.filter((s) => s.nights < COMFORTABLE_STAY_NIGHTS).length / Math.max(1, item.stays.length);
    const stayQuality = m.stayBalance * (1 - 0.5 * rushed);
    const score =
      0.18 * total(m.flightTotalCzk) +
      0.1 * perStop(m.flightTotalCzk / Math.max(1, item.stays.length)) +
      0.1 * perNight(m.estimatedTotalCzk / Math.max(1, m.totalNights)) +
      0.13 * m.appeal +
      0.07 * diversity +
      0.08 * stayQuality +
      0.06 * travel(m.travelMinutes === undefined ? Number.NaN : m.travelMinutes / m.flights) +
      comfortWeight * m.directShare +
      0.1 * m.geoEfficiency +
      0.05 * (m.returnToOrigin ? 1 : 0.5) +
      (style === "any" ? 0 : 0.07 * styleScore(item.stays.map((s) => s.code), style));
    scores.set(item.id, score);
  }
  return scores;
}

export function experienceScore(item: EurotripItinerary): number {
  const m = item.metrics;
  return 0.5 * m.appeal + 0.3 * (m.countries / Math.max(1, item.stays.length)) + 0.1 * m.geoEfficiency + 0.1 * m.directShare;
}

const routeOf = (item: EurotripItinerary) => item.stays.map((s) => s.code).join(">");

/**
 * Picks up to three distinct routes and their roles. Deterministic: ties are
 * broken by price, then by id.
 */
export function selectCards(all: EurotripItinerary[], options: RankingOptions): EurotripCard[] {
  if (all.length === 0) return [];
  // One itinerary per route (origin + stop sequence): its cheapest dates.
  const perRoute = new Map<string, EurotripItinerary>();
  for (const item of all) {
    const key = `${item.origin}:${routeOf(item)}`;
    const kept = perRoute.get(key);
    if (!kept || item.metrics.flightTotalCzk < kept.metrics.flightTotalCzk || (item.metrics.flightTotalCzk === kept.metrics.flightTotalCzk && item.id < kept.id)) perRoute.set(key, item);
  }
  const items = [...perRoute.values()];
  const balanced = balancedScores(items, options);
  const byPrice = [...items].sort((a, b) => a.metrics.flightTotalCzk - b.metrics.flightTotalCzk || a.id.localeCompare(b.id));
  const byBalanced = [...items].sort((a, b) => (balanced.get(b.id)! - balanced.get(a.id)!) || a.metrics.flightTotalCzk - b.metrics.flightTotalCzk || a.id.localeCompare(b.id));
  const cheapest = byPrice[0];

  const cards: EurotripCard[] = [];
  const usedRoutes = new Set<string>();
  const add = (item: EurotripItinerary | undefined, role: EurotripRole) => {
    if (!item) return;
    const existing = cards.find((card) => card.itinerary.id === item.id);
    if (existing) {
      existing.roles.push(role);
      return;
    }
    cards.push({ roles: [role], itinerary: item });
    usedRoutes.add(routeOf(item));
  };

  const recommended = byBalanced[0];
  add(recommended, "recommended");
  // The cheapest is always the cheapest — merged into the recommended card when it is the same trip.
  add(cheapest, "cheapest");

  // Within +25 % of the cheapest price per destination — for routes of one length the same as +25 % of the cheapest
  // total; with a range of lengths a longer route that is not dearer per city can be the experience pick.
  const perStop = (item: EurotripItinerary) => item.metrics.flightTotalCzk / Math.max(1, item.stays.length);
  const limit = Math.min(...items.map(perStop)) * (1 + EXPERIENCE_PRICE_TOLERANCE);
  const experience = [...items]
    .filter((item) => perStop(item) <= limit && !usedRoutes.has(routeOf(item)))
    .sort((a, b) => experienceScore(b) - experienceScore(a) || a.metrics.flightTotalCzk - b.metrics.flightTotalCzk || a.id.localeCompare(b.id))[0];
  if (experience) add(experience, "experience");
  else {
    // No distinct route within the tolerance: the best experience among the shown cards gets the label.
    const best = [...cards].sort((a, b) => experienceScore(b.itinerary) - experienceScore(a.itinerary))[0];
    if (best && experienceScore(best.itinerary) > 0) best.roles.push("experience");
  }
  return cards;
}
