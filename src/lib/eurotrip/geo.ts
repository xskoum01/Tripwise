import { airportCoordinates, getDestinationProfile, type DestinationCoordinates } from "@/lib/destinations/profiles";
import { regionOfDestination } from "@/lib/destinations/regions";

/**
 * Geography of a route: great-circle distances and how efficiently a route
 * loops instead of zig-zagging. Coordinates come from our destination
 * metadata; provider coordinates (Explore `gps_coordinates`) fill the gaps.
 */

export type CoordinateLookup = (code: string) => DestinationCoordinates | undefined;

export function haversineKm(a: DestinationCoordinates, b: DestinationCoordinates): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)));
}

/** Lookup preferring our metadata, then coordinates the provider sent with the legs. */
export function coordinateLookup(extra: Record<string, DestinationCoordinates | undefined> = {}): CoordinateLookup {
  return (code) => airportCoordinates(code) ?? extra[code];
}

export function distanceKm(a: string, b: string, lookup: CoordinateLookup): number | undefined {
  const ca = lookup(a);
  const cb = lookup(b);
  return ca && cb ? haversineKm(ca, cb) : undefined;
}

/**
 * Route length and efficiency for home → stops → home. Efficiency compares
 * the actual length with the shortest loop that still reaches the farthest
 * stop (2 × its distance): 1 = straight out and back, a clean loop ≈ 0.6–0.8,
 * zig-zags and backtracking score lower. Unknown coordinates → undefined.
 */
export function routeGeometry(points: string[], lookup: CoordinateLookup): { km: number; efficiency: number } | undefined {
  const coords = points.map(lookup);
  if (coords.some((c) => !c)) return undefined;
  const known = coords as DestinationCoordinates[];
  let km = 0;
  for (let i = 1; i < known.length; i++) km += haversineKm(known[i - 1], known[i]);
  const home = known[0];
  const farthest = Math.max(...known.map((c) => haversineKm(home, c)));
  if (km === 0) return { km: 0, efficiency: 1 };
  return { km, efficiency: Math.max(0, Math.min(1, (2 * farthest) / km)) };
}

/** Eurotrip stops are European only (Explore area = Europe); unknown places are not offered. */
export function isEuropeanStop(code: string): boolean {
  const profile = getDestinationProfile(code);
  return regionOfDestination(code, profile.country, airportCoordinates(code)) === "europe";
}
