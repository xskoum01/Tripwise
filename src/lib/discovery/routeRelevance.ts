/**
 * Route relevance for the discovery catalogue.
 *
 * Some valid flights are poor *discoveries* for Czech travellers — e.g. a
 * Prague ↔ Vienna hop. Those origin–destination pairs are hidden from the
 * discovery presentation only (catalogue grid, featured picks, recent strip,
 * destination cards). The offers stay stored, searches and trip detail pages
 * keep showing them, and a destination stays eligible from every other origin.
 *
 * Deliberately a short, explicit list of pairs (both directions) rather than a
 * distance threshold or a destination blacklist. Configure it with
 * DISCOVERY_EXCLUDED_ROUTES ("PRG-VIE,PRG-BRQ"; "none" turns the policy off).
 */

export type RoutePair = readonly [string, string];

export const DEFAULT_EXCLUDED_ROUTES: readonly RoutePair[] = [
  ["PRG", "VIE"],
  ["PRG", "BRQ"],
];

const IATA = /^[A-Z]{3}$/;

export function parseExcludedRoutes(value: string | undefined): RoutePair[] {
  if (value === undefined || value.trim() === "") return [...DEFAULT_EXCLUDED_ROUTES];
  if (value.trim().toLowerCase() === "none") return [];
  return value
    .split(",")
    .map((pair) => pair.split("-").map((code) => code.trim().toUpperCase()))
    .filter((codes): codes is [string, string] => codes.length === 2 && codes.every((code) => IATA.test(code)) && codes[0] !== codes[1]);
}

/** True when the route (in either direction) is on the exclusion list. */
export function isExcludedDiscoveryRoute(origin: string, destination: string, excluded: readonly RoutePair[]): boolean {
  return excluded.some(([a, b]) => (a === origin && b === destination) || (a === destination && b === origin));
}

/** Discovery offers without excluded routes — applied before grouping so a poor route never represents a destination. */
export function withRelevantRoutes<T extends { origin: string; destinationCode: string }>(offers: T[], excluded: readonly RoutePair[]): T[] {
  if (excluded.length === 0) return offers;
  return offers.filter((offer) => !isExcludedDiscoveryRoute(offer.origin, offer.destinationCode, excluded));
}
