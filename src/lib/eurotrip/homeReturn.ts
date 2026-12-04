import { groundAccessCzk } from "./costs";
import { addDays, daysBetween, inWindow } from "./dates";
import type { Rejection } from "./eligibility";
import { checkInDate, maxStayNights } from "./stays";
import type { DateWindow, EurotripLeg, EurotripSearchRequest } from "./types";

/**
 * The flight home: any of the selected home airports, the starting one first.
 * With one selected airport the trip returns where it started; an airport the
 * user did not select is never a return airport.
 */

export function permittedReturnAirports(origin: string, request: Pick<EurotripSearchRequest, "origins">): string[] {
  return [origin, ...request.origins.filter((code) => code !== origin)];
}

/** Dates the flight home may depart on, given the stops flown so far (`legs` without the return); undefined when none fits. */
export function returnWindow(legs: EurotripLeg[], request: EurotripSearchRequest): DateWindow | undefined {
  const start = legs[0].date;
  const arrival = checkInDate(legs[legs.length - 1]);
  let from = addDays(arrival, request.minNightsPerStop);
  const earliestTotal = addDays(start, request.nights.min);
  if (earliestTotal > from) from = earliestTotal;
  let to = addDays(start, request.nights.max);
  const longest = addDays(arrival, maxStayNights(request));
  if (longest < to) to = longest;
  if (request.latestReturn && request.latestReturn < to) to = request.latestReturn;
  return from <= to ? { from, to } : undefined;
}

export function rejectReturnLeg(origin: string, legs: EurotripLeg[], leg: EurotripLeg, request: EurotripSearchRequest): Rejection | undefined {
  const last = legs[legs.length - 1];
  if (!last || leg.from !== last.to) return "not-connected";
  if (!permittedReturnAirports(origin, request).includes(leg.to)) return "wrong-return";
  const nights = daysBetween(checkInDate(last), leg.date);
  if (nights < 0) return "chronology";
  if (nights < request.minNightsPerStop) return "short-stay";
  const window = returnWindow(legs, request);
  if (!window || !inWindow(leg.date, window)) return "too-long";
  return undefined;
}

/**
 * Best flight home among the offers for one path: inside the window, then the
 * lowest ticket + ground cost (getting home from another selected airport
 * costs more than from the one the trip started at), ties broken by the trip
 * length closest to the target, then the starting airport.
 */
export function pickReturnLeg(origin: string, legs: EurotripLeg[], offers: EurotripLeg[], request: EurotripSearchRequest): EurotripLeg | undefined {
  const target = Math.round((request.nights.min + request.nights.max) / 2);
  const start = legs[0].date;
  const cost = (leg: EurotripLeg) => leg.priceCzk + (groundAccessCzk(origin, leg.to) ?? 0);
  return offers
    .filter((offer) => !rejectReturnLeg(origin, legs, offer, request))
    .sort(
      (a, b) =>
        cost(a) - cost(b) ||
        Math.abs(daysBetween(start, a.date) - target) - Math.abs(daysBetween(start, b.date) - target) ||
        Number(b.to === origin) - Number(a.to === origin) ||
        a.to.localeCompare(b.to),
    )[0];
}
