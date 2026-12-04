/**
 * Public trip identifier: a short, stable hash of the internal catalogue id.
 *
 * - Deterministic, so a URL can be built anywhere (server, client, legacy
 *   redirect) without storing a mapping, and it survives restarts.
 * - The internal id already encodes the exact itinerary (route, dates, airline,
 *   flight variant), so a different itinerary gets a different public id while
 *   a price refresh of the same itinerary keeps it.
 * - No price, airline or flight number is visible in the URL.
 *
 * 8 hex characters (32 bits) from a 53-bit hash; collisions are additionally
 * scoped by the route in the URL and detected by the resolver.
 */
export const PUBLIC_ID_LENGTH = 8;
export const PUBLIC_ID_PATTERN = /^[0-9a-f]{8}$/;

// cyrb53 — small, well-distributed non-cryptographic string hash (public domain).
function cyrb53(value: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function publicTripId(internalId: string): string {
  return cyrb53(internalId).toString(16).padStart(14, "0").slice(-PUBLIC_ID_LENGTH);
}
