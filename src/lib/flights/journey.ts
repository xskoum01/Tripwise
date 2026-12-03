import type { FlightSegment } from "@/lib/search/types";

/**
 * Journey facts of one flight direction, from the provider's segment data only.
 *
 * Segment times are local times of the airport they belong to (that is how
 * Google Flights reports them). So:
 *   - airborne time comes from the provider's per-segment duration (it already
 *     accounts for time zones),
 *   - a layover is measured between two local times at the *same* airport,
 *     which needs no time-zone conversion.
 * Nothing is guessed: a missing duration, time or airport makes the result unknown.
 */

const MINUTE = 60_000;

function localMinutes(dateTime: string): number | undefined {
  // "YYYY-MM-DDTHH:mm" (seconds optional). Parsed as UTC only to get a stable
  // difference between two local times of the same airport.
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(dateTime);
  if (!match) return undefined;
  const [, y, mo, d, h, mi] = match.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) / MINUTE;
}

/** Minutes on the ground between two consecutive segments (same airport), else undefined. */
export function layoverMinutes(previous: FlightSegment, next: FlightSegment): number | undefined {
  if (previous.destination !== next.origin) return undefined;
  const arrived = localMinutes(previous.arrivalDateTime);
  const departs = localMinutes(next.departureDateTime);
  if (arrived === undefined || departs === undefined || departs < arrived) return undefined;
  return departs - arrived;
}

/**
 * Door-to-door time of one direction: every segment's provider duration plus
 * every layover. Undefined when any piece is unknown (never the airborne sum
 * alone, which hides overnight connections).
 */
export function journeyDurationMinutes(segments: FlightSegment[]): number | undefined {
  if (segments.length === 0) return undefined;
  let total = 0;
  for (let i = 0; i < segments.length; i++) {
    const flown = segments[i].durationMinutes;
    if (flown === undefined || !Number.isFinite(flown) || flown <= 0) return undefined;
    total += flown;
    if (i > 0) {
      const ground = layoverMinutes(segments[i - 1], segments[i]);
      if (ground === undefined) return undefined;
      total += ground;
    }
  }
  return total;
}

/**
 * Calendar days between the first departure and the last arrival, both in
 * local time — 1 for "+1 den". Undefined when a date is missing.
 */
export function arrivalDayOffset(segments: FlightSegment[]): number | undefined {
  const first = segments[0]?.departureDateTime;
  const last = segments[segments.length - 1]?.arrivalDateTime;
  if (!first || !last || first.length < 10 || last.length < 10) return undefined;
  const from = Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1, Number(first.slice(8, 10)));
  const to = Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)) - 1, Number(last.slice(8, 10)));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
  return Math.round((to - from) / (24 * 60 * MINUTE));
}

/** "+1 den", "+2 dny", "−1 den" (date line crossed westwards); undefined for the same day. */
export function dayOffsetLabel(offset: number | undefined): string | undefined {
  if (!offset) return undefined;
  const n = Math.abs(offset);
  const unit = n === 1 ? "den" : n < 5 ? "dny" : "dní";
  return `${offset > 0 ? "+" : "−"}${n} ${unit}`;
}
