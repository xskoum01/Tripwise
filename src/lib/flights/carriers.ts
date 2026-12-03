import { AIRLINE_BY_IATA, AIRLINES, type AirlineDefinition } from "@/lib/search/airlines";
import type { FlightSegment } from "@/lib/search/types";

/**
 * Who sells each part of an itinerary, read from the segments themselves —
 * never from the itinerary-level airline string ("Eurowings + Vueling").
 *
 * A ticket is sold under the *marketing* flight number, so the flight-number
 * prefix wins. The carrier name the provider reports is the operating airline
 * when it differs (codeshare); it is only used when no flight number is known.
 */

export type SegmentCarrier = {
  /** Stable key for comparing segments: a known airline id, else the IATA prefix, else the lower-cased name. */
  key: string;
  /** Airline that markets (sells) the segment, when it is one we know. */
  marketing?: AirlineDefinition;
  /** Display name of the airline that sells the segment. */
  name: string;
  /** Operating airline name when the provider reports a different one (codeshare). */
  operatedBy?: string;
};

/** IATA designator of a flight number: "EW 4228" → "EW", "W4 6136" → "W4". */
export function flightNumberPrefix(flightNumber: string | undefined): string | undefined {
  const match = /^([A-Z][A-Z0-9]|[0-9][A-Z])\s*\d/.exec(flightNumber?.trim().toUpperCase() ?? "");
  return match?.[1];
}

export function airlineByName(name: string | undefined): AirlineDefinition | undefined {
  const lower = name?.trim().toLowerCase();
  if (!lower) return undefined;
  return AIRLINES.find((airline) => {
    const known = airline.name.toLowerCase();
    return lower === known || lower.startsWith(`${known} `) || lower.includes(known);
  });
}

export function segmentCarrier(segment: FlightSegment): SegmentCarrier | undefined {
  const prefix = flightNumberPrefix(segment.flightNumber);
  const byNumber = prefix ? AIRLINE_BY_IATA.get(prefix) : undefined;
  const byName = airlineByName(segment.carrierName);
  const marketing = byNumber ?? (prefix ? undefined : byName);
  const operatedBy = marketing && byName && byName.id !== marketing.id ? byName.name : undefined;
  if (marketing) return { key: marketing.id, marketing, name: marketing.name, operatedBy };
  if (prefix) return { key: `iata:${prefix}`, name: segment.carrierName?.trim() || prefix };
  const name = segment.carrierName?.trim();
  return name ? { key: `name:${name.toLowerCase()}`, name } : undefined;
}

/**
 * The one airline selling a whole direction, or why there is none:
 *   - "single"  — every segment is sold by the same airline
 *   - "multi"   — segments sold by different airlines (one ticket may still exist, e.g. via an agency)
 *   - "unknown" — no segments, or a segment without any airline information
 */
export type DirectionCarrier = { kind: "single"; carrier: SegmentCarrier } | { kind: "multi"; names: string[] } | { kind: "unknown" };

export function directionCarrier(segments: FlightSegment[]): DirectionCarrier {
  if (segments.length === 0) return { kind: "unknown" };
  const carriers = segments.map(segmentCarrier);
  if (carriers.some((c) => !c)) return { kind: "unknown" };
  const known = carriers as SegmentCarrier[];
  const keys = new Set(known.map((c) => c.key));
  if (keys.size === 1) return { kind: "single", carrier: known[0] };
  return { kind: "multi", names: [...new Set(known.map((c) => c.name))] };
}
