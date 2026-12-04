import { getDestinationProfile } from "@/lib/destinations/profiles";
import { daysBetween } from "./dates";
import type { EurotripLeg, EurotripSearchRequest, Stay } from "./types";

/** Check-in at a stop = the actual arrival date of the leg (an overnight flight arrives the next day). */
export function checkInDate(leg: EurotripLeg): string {
  return leg.arrivalDate && leg.arrivalDate > leg.date ? leg.arrivalDate : leg.date;
}

/** Longest stay at one stop that still leaves room for the minimum stays of the other stops of the shortest allowed route. */
export function maxStayNights(request: Pick<EurotripSearchRequest, "nights" | "minNightsPerStop" | "destinations">): number {
  return request.nights.max - request.minNightsPerStop * (request.destinations.min - 1);
}

/**
 * Stays between consecutive legs: check-in on the real arrival date, check-out
 * on the onward departure date. `legs` includes the flight home.
 */
export function staysOf(legs: EurotripLeg[]): Stay[] {
  const stays: Stay[] = [];
  for (let i = 0; i < legs.length - 1; i++) {
    const arrive = checkInDate(legs[i]);
    const depart = legs[i + 1].date;
    const profile = getDestinationProfile(legs[i].to, { city: legs[i].toCity, country: legs[i].toCountry });
    stays.push({ code: legs[i].to, city: profile.city, country: profile.country, arriveDate: arrive, departDate: depart, nights: Math.max(0, daysBetween(arrive, depart)) });
  }
  return stays;
}
