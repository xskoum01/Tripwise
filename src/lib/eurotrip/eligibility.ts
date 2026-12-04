import { getDestinationProfile } from "@/lib/destinations/profiles";
import { isExcludedDiscoveryRoute, type RoutePair } from "@/lib/discovery/routeRelevance";
import { addDays, daysBetween, inWindow } from "./dates";
import { rejectReturnLeg } from "./homeReturn";
import { checkInDate, maxStayNights } from "./stays";
import { distanceKm, type CoordinateLookup } from "./geo";
import type { EurotripLeg, EurotripSearchRequest } from "./types";

/**
 * Hard rules every Eurotrip must satisfy. Pure; used while planning (to prune
 * partial routes early) and as a final gate on complete itineraries.
 */

/** Departure airports of the app — never a Eurotrip stop (they are "home"). */
export const HOME_AIRPORTS = ["PRG", "VIE", "BRQ", "PED", "BTS", "OSR", "KTW"] as const;

/** Two stops closer than this are the same place (e.g. Milan Malpensa and Bergamo). */
const SAME_PLACE_KM = 120;

export type EligibilityContext = {
  request: EurotripSearchRequest;
  lookup: CoordinateLookup;
  minHopKm: number;
  excludedRoutes: readonly RoutePair[];
  /** Earliest acceptable departure date of any leg. */
  minDate: string;
};

export type Rejection =
  | "not-connected"
  | "too-soon"
  | "outside-window"
  | "chronology"
  | "short-stay"
  | "long-stay"
  | "home-airport"
  | "duplicate"
  | "regional-hop"
  | "unknown-geography"
  | "too-long"
  | "budget"
  | "wrong-return"
  | "too-many-stops"
  | "too-few-stops"
  | "missing-required";

export function placeKey(code: string, fallbackCity?: string): string {
  return getDestinationProfile(code, { city: fallbackCity }).city.toLowerCase();
}

export function isHomeAirport(code: string): boolean {
  return (HOME_AIRPORTS as readonly string[]).includes(code);
}

/**
 * Can `leg` be appended to the stops already flown (`legs`, starting at `origin`)
 * as the flight to the next STOP (not the flight home)?
 */
export function rejectStopLeg(origin: string, legs: EurotripLeg[], leg: EurotripLeg, ctx: EligibilityContext): Rejection | undefined {
  const { request } = ctx;
  const previous = legs[legs.length - 1];
  const here = previous ? previous.to : origin;
  if (leg.from !== here) return "not-connected";
  if (leg.date < ctx.minDate) return "too-soon";
  if (!previous && !inWindow(leg.date, request.departureWindow)) return "outside-window";

  if (previous) {
    const nights = daysBetween(checkInDate(previous), leg.date);
    if (nights < 0) return "chronology";
    if (nights < request.minNightsPerStop) return "short-stay";
    if (nights > maxStayNights(request)) return "long-stay";
  }

  // This stop and the stops still needed to reach the minimum count need their minimum stays inside the total length.
  const start = legs[0]?.date ?? leg.date;
  const stopNumber = legs.length + 1;
  if (stopNumber > request.destinations.max) return "too-many-stops";
  const staysLeft = Math.max(1, request.destinations.min - stopNumber + 1);
  if (daysBetween(start, checkInDate(leg)) + staysLeft * request.minNightsPerStop > request.nights.max) return "too-long";
  if (request.latestReturn && addDays(checkInDate(leg), staysLeft * request.minNightsPerStop) > request.latestReturn) return "too-long";

  if (isHomeAirport(leg.to)) return "home-airport";
  const visited = [origin, ...legs.map((l) => l.to)];
  const key = placeKey(leg.to, leg.toCity);
  for (const code of visited) {
    if (code === leg.to || placeKey(code) === key) return "duplicate";
    const km = distanceKm(code, leg.to, ctx.lookup);
    if (km !== undefined && km < SAME_PLACE_KM) return "duplicate";
  }
  if (isExcludedDiscoveryRoute(leg.from, leg.to, ctx.excludedRoutes)) return "regional-hop";
  const hop = distanceKm(leg.from, leg.to, ctx.lookup);
  if (hop === undefined) return "unknown-geography";
  if (hop < ctx.minHopKm) return "regional-hop";
  return undefined;
}

/**
 * Full validation of a complete journey (all legs incl. the flight home).
 * Returns every violated rule; an empty list means the itinerary is eligible.
 */
export function validateJourney(legs: EurotripLeg[], ctx: EligibilityContext): Rejection[] {
  const { request } = ctx;
  const stops = legs.length - 1;
  if (stops < request.destinations.min) return ["too-few-stops"];
  if (stops > request.destinations.max) return ["too-many-stops"];
  const origin = legs[0].from;
  const problems = new Set<Rejection>();
  for (let i = 0; i < stops; i++) {
    const reason = rejectStopLeg(origin, legs.slice(0, i), legs[i], ctx);
    if (reason) problems.add(reason);
  }
  const reason = rejectReturnLeg(origin, legs.slice(0, -1), legs[legs.length - 1], request);
  if (reason) problems.add(reason);
  const total = legs.reduce((sum, leg) => sum + leg.priceCzk, 0);
  if (request.maxFlightBudgetPerPerson !== undefined && total > request.maxFlightBudgetPerPerson) problems.add("budget");
  if (request.requiredDestination && !legs.slice(0, -1).some((leg) => leg.to === request.requiredDestination || placeKey(leg.to) === placeKey(request.requiredDestination!))) {
    problems.add("missing-required");
  }
  return [...problems];
}
