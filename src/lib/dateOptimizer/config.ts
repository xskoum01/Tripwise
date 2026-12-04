/**
 * Google Flights Calendar date optimiser — configuration (server-side).
 * Enabled by default for interactive search (set DATE_OPTIMIZER_ENABLED=false
 * to turn it off); discovery scans stay off unless DATE_OPTIMIZER_IN_DISCOVERY
 * is "true". Every limit is configurable. Calendar calls always
 * share the existing per-search / per-scan CreditBudget — there is no
 * separate credit allowance.
 */

export type DateOptimizerConfig = {
  enabled: boolean;
  /** Max routes (origin → destination) optimised per search. */
  maxRoutes: number;
  /** Max Calendar requests per search (paid or cached). */
  maxCalendarRequests: number;
  cacheTtlMinutes: number;
  /** Skip paid Calendar calls when the global monthly remainder is at or below this. */
  minRemainingCredits: number;
  /** Flexible searches: optimise only when fewer well-suited results than this were found. */
  minSuitableResults: number;
  /** Calendar dates kept per route (cheapest first). */
  offersPerRoute: number;
  /** Also run during discovery scans (shares the scan budget). */
  inDiscovery: boolean;
};

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getDateOptimizerConfig(env: NodeJS.ProcessEnv = process.env): DateOptimizerConfig {
  return {
    enabled: env.DATE_OPTIMIZER_ENABLED !== "false",
    maxRoutes: int(env.DATE_OPTIMIZER_MAX_ROUTES, 2, 1, 5),
    maxCalendarRequests: int(env.DATE_OPTIMIZER_MAX_CALENDAR_REQUESTS, 2, 0, 5),
    cacheTtlMinutes: int(env.DATE_OPTIMIZER_CACHE_TTL_MINUTES, 360, 0, 7 * 24 * 60),
    minRemainingCredits: int(env.DATE_OPTIMIZER_MIN_REMAINING_CREDITS, 60, 0, 100000),
    minSuitableResults: int(env.DATE_OPTIMIZER_MIN_SUITABLE_RESULTS, 4, 0, 50),
    offersPerRoute: int(env.DATE_OPTIMIZER_OFFERS_PER_ROUTE, 3, 1, 10),
    inDiscovery: env.DATE_OPTIMIZER_IN_DISCOVERY === "true",
  };
}
