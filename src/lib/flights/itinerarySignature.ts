import type { FlightSegment } from "@/lib/search/types";

/**
 * Stable identity of a concrete flight itinerary, built from segment data only
 * (airports, local departure date/time, flight number) — never from the
 * catalogue id or the airline name. Used to recognise "the same flights"
 * across price refreshes and to keep genuine alternatives apart.
 */

function segmentKey(segment: FlightSegment): string {
  const flightNumber = (segment.flightNumber ?? "").replace(/\s+/g, "").toUpperCase() || "?";
  return `${segment.origin}-${segment.destination}@${segment.departureDateTime.slice(0, 16)}#${flightNumber}`;
}

/** Signature of one direction; undefined when the direction is unknown. */
export function directionSignature(segments: FlightSegment[] | undefined): string | undefined {
  if (!segments || segments.length === 0) return undefined;
  return segments.map(segmentKey).join("|");
}

/** Signature of a complete round trip; undefined unless both directions are known. */
export function itinerarySignature(outbound: FlightSegment[] | undefined, inbound: FlightSegment[] | undefined): string | undefined {
  const out = directionSignature(outbound);
  const back = directionSignature(inbound);
  return out && back ? `${out}>>${back}` : undefined;
}

/** Short deterministic hash (FNV-1a, 6 hex chars) for ids. */
export function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 6);
}
