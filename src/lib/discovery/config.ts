import type { OriginAirport } from "@/lib/search/types";
import { parseExcludedRoutes, type RoutePair } from "./routeRelevance";

/**
 * Discovery scanner configuration. Everything is overridable through
 * environment variables so the scan breadth (and therefore the number of
 * provider requests) stays under the operator's control.
 */
export type DiscoveryConfig = {
  /** Groups of origins searched together (the Ryanair adapter uses up to 2 per search). */
  originGroups: OriginAirport[][];
  /** Number of consecutive date windows to scan. */
  windows: number;
  /** Length of one date window in days. */
  windowDays: number;
  /** Days from today before the first window starts. */
  startOffsetDays: number;
  /** Night ranges, rotated across windows. */
  nightRanges: Array<{ min: number; max: number }>;
  /** Cheapest destinations per origin expanded into round trips (adapter clamps to 1–6). */
  destinationsPerOrigin: number;
  /** Pause between scan profiles, to stay gentle with public endpoints. */
  delayBetweenProfilesMs: number;
  /** Abort the scan after this many consecutive failing profiles. */
  maxConsecutiveFailures: number;
  /** Offer is hidden when it was not re-confirmed for this long. */
  offerTtlHours: number;
  /** Expired offers are kept (for favourites / detail pages) this long, then pruned. */
  pruneAfterDays: number;
  /** Manual refresh cooldown. */
  minScanIntervalMinutes: number;
  /** A scan lock older than this is considered stale (crashed process). */
  staleLockMinutes: number;
  /** Max new destination photos resolved per scan. */
  photoLookupsPerScan: number;
  /** Manual scans in production builds must be explicitly allowed. */
  allowScanInProduction: boolean;
  /** Directory for the JSON stores. */
  dataDir: string;
  /** Origin–destination pairs (both directions) hidden from discovery presentation only. */
  excludedRoutes: RoutePair[];
  /** Long-haul discovery steps per scan (rotated, after all European steps; 0 = none). */
  longHaulStepsPerScan: number;
};

const VALID_ORIGINS: OriginAirport[] = ["PRG", "VIE", "BRQ", "PED", "BTS", "OSR", "KTW"];

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function parseOriginGroups(value: string | undefined): OriginAirport[][] {
  // Every home-region airport with Ryanair fares; free source (public fare finder), groups of max. 2 airports.
  const fallback: OriginAirport[][] = [["PRG", "VIE"], ["BRQ", "KTW"], ["BTS", "PED"], ["OSR"]];
  if (!value) return fallback;
  const groups = value
    .split(",")
    .map((group) =>
      group
        .split("+")
        .map((code) => code.trim().toUpperCase())
        .filter((code): code is OriginAirport => VALID_ORIGINS.includes(code as OriginAirport))
        .slice(0, 2),
    )
    .filter((group) => group.length > 0);
  return groups.length > 0 ? groups : fallback;
}

function parseNightRanges(value: string | undefined): Array<{ min: number; max: number }> {
  const fallback = [
    { min: 2, max: 4 },
    { min: 4, max: 7 },
  ];
  if (!value) return fallback;
  const ranges = value
    .split(",")
    .map((range) => range.split("-").map((n) => Number(n.trim())))
    .filter(([min, max]) => Number.isFinite(min) && Number.isFinite(max) && min >= 1 && max >= min && max <= 21)
    .map(([min, max]) => ({ min, max }));
  return ranges.length > 0 ? ranges : fallback;
}

export function getDiscoveryConfig(env: NodeJS.ProcessEnv = process.env): DiscoveryConfig {
  return {
    originGroups: parseOriginGroups(env.DISCOVERY_ORIGIN_GROUPS),
    windows: int(env.DISCOVERY_WINDOWS, 3, 1, 8),
    windowDays: int(env.DISCOVERY_WINDOW_DAYS, 21, 7, 45),
    startOffsetDays: int(env.DISCOVERY_START_OFFSET_DAYS, 3, 1, 60),
    nightRanges: parseNightRanges(env.DISCOVERY_NIGHT_RANGES),
    destinationsPerOrigin: int(env.DISCOVERY_DESTINATIONS_PER_ORIGIN, 5, 1, 6),
    delayBetweenProfilesMs: int(env.DISCOVERY_DELAY_MS, 1500, 0, 30000),
    maxConsecutiveFailures: int(env.DISCOVERY_MAX_CONSECUTIVE_FAILURES, 2, 1, 10),
    offerTtlHours: int(env.DISCOVERY_OFFER_TTL_HOURS, 72, 6, 24 * 14),
    pruneAfterDays: int(env.DISCOVERY_PRUNE_AFTER_DAYS, 14, 1, 90),
    minScanIntervalMinutes: int(env.DISCOVERY_MIN_SCAN_INTERVAL_MINUTES, 10, 0, 24 * 60),
    staleLockMinutes: int(env.DISCOVERY_STALE_LOCK_MINUTES, 15, 2, 120),
    photoLookupsPerScan: int(env.DISCOVERY_PHOTO_LOOKUPS_PER_SCAN, 12, 0, 50),
    allowScanInProduction: (env.ALLOW_DISCOVERY_SCAN_IN_PRODUCTION ?? "false").toLowerCase() === "true",
    dataDir: env.DISCOVERY_DATA_DIR ?? ".data",
    excludedRoutes: parseExcludedRoutes(env.DISCOVERY_EXCLUDED_ROUTES),
    longHaulStepsPerScan: int(env.DISCOVERY_LONG_HAUL_STEPS_PER_SCAN, 2, 0, 10),
  };
}
