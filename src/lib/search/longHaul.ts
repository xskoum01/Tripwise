import { distanceFromOriginKm, getDestinationProfile } from "@/lib/destinations/profiles";
import { LONG_HAUL_REGIONS, regionOfDestination } from "@/lib/destinations/regions";
import { isLongHaulScope, type ExploreScope } from "./regionScopes";

/**
 * Long-haul classification and its isolated consequences (pure, client-safe).
 *
 * A trip is long-haul when the destination is more than ~3 500 km from the
 * departure airport, or — distance unknown — lies in a long-haul region (Asia,
 * the Americas, sub-Saharan Africa, Indian Ocean, Oceania) or the one-way
 * flight takes more than ~6 h. European and North African destinations (the
 * Canaries, Cyprus, Egypt) are never long-haul. Used for:
 *  - the long-haul duration policy (durationPolicy.ts, intent "longHaul"),
 *  - not penalising one connection like a regional change of planes (scoring),
 *  - never highlighting an impractically short long-haul stay (browse.ts).
 */

export const LONG_HAUL_DISTANCE_KM = 3500;
export const LONG_HAUL_FLIGHT_MINUTES = 360;
/** Beyond this distance a stay shorter than a week is impractical (Bangkok, New York); Dubai is closer. */
export const FAR_HAUL_DISTANCE_KM = 5500;

export type HaulFacts = {
  origin: string;
  destinationCode: string;
  /** Czech country name (for destinations without known coordinates). */
  country?: string;
  /** One-way flight time in minutes, when the provider states it. */
  flightMinutes?: number;
};

export type Haul = "short" | "long" | "far";

export function haulOf(facts: HaulFacts): Haul {
  const profile = getDestinationProfile(facts.destinationCode, { country: facts.country });
  const region = regionOfDestination(facts.destinationCode, profile.country || facts.country, profile.coords);
  // The Canaries or Cyprus are far, but they are a European holiday, never long-haul.
  if (region === "europe" || region === "north-africa") return "short";
  const distance = distanceFromOriginKm(facts.origin, facts.destinationCode);
  if (distance !== undefined) return distance > FAR_HAUL_DISTANCE_KM ? "far" : distance > LONG_HAUL_DISTANCE_KM ? "long" : "short";
  if (region && LONG_HAUL_REGIONS.has(region)) return "far";
  if (facts.flightMinutes !== undefined && facts.flightMinutes > LONG_HAUL_FLIGHT_MINUTES) return "long";
  return "short";
}

export function isLongHaul(facts: HaulFacts): boolean {
  return haulOf(facts) !== "short";
}

/** Shortest stay worth recommending: a week for far destinations, 4 nights for the Gulf; none for short trips. */
export function minPracticalNights(facts: HaulFacts): number | undefined {
  const haul = haulOf(facts);
  return haul === "far" ? 7 : haul === "long" ? 4 : undefined;
}

/**
 * Isolated scoring relief (added on top of the unchanged global weights):
 * on a long-haul trip one connection per direction is normal, so it costs
 * only a little comfort/risk instead of the regional penalty. Direct flights,
 * short trips and two or more connections get nothing.
 */
export function longHaulConnectionRelief(trip: HaulFacts & { direct: boolean; stops?: number; segmentsPerDirection?: number }): { comfort: number; risk: number } {
  if (trip.direct) return { comfort: 0, risk: 0 };
  const stops = trip.stops ?? (trip.segmentsPerDirection !== undefined ? trip.segmentsPerDirection - 1 : 1);
  if (stops > 1 || !isLongHaul(trip)) return { comfort: 0, risk: 0 };
  return { comfort: 14, risk: 7 };
}

/**
 * Is the request about a long-haul trip? A long-haul region scope ("Asie",
 * "Karibik") or named destinations that are all far away ("Bali", "Thajsko").
 * The Gulf (Dubai) is long-haul by distance but not "far" — it keeps the usual
 * duration policy, a few nights there are normal.
 */
export function isLongHaulRequest(request: { exploreScope?: ExploreScope; destinationCodes?: string[]; origins: string[] }): boolean {
  if (isLongHaulScope(request.exploreScope)) return true;
  const codes = request.destinationCodes ?? [];
  const origin = request.origins[0] ?? "PRG";
  return codes.length > 0 && codes.every((code) => haulOf({ origin, destinationCode: code }) === "far");
}
