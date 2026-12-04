/**
 * SerpApi configuration (server-side only). All limits are configurable via
 * environment variables; defaults follow the free plan (250 searches/month).
 */

export type SerpApiCategory = "discovery" | "interactive" | "accommodation" | "testing";

export type SerpApiConfig = {
  apiKey?: string;
  /** Global monthly ceiling Tripwise may use (≤ plan quota). */
  monthlyLimit: number;
  /** Planned split of the monthly ceiling. */
  allocations: Record<SerpApiCategory, number>;
  /** Normal operations stop when the remaining global quota drops to this value. */
  reserveCredits: number;
  dailyLimit: number;
  hourlyLimit: number;
  /** Max paid searches one user search may trigger. */
  maxCreditsPerSearch: number;
  /** Max paid searches one manual discovery refresh may trigger. */
  maxCreditsPerScan: number;
  /** Max departure airports queried separately by one flexible search. */
  exploreMaxOrigins: number;
  /** Max Explore destinations kept per response (limits weather lookups). */
  exploreMaxResults: number;
  /** Explore items above this price (in `currency`) are treated as implausible. */
  exploreMaxPrice: number;
  /** Explore items departing sooner than this many days are dropped. */
  exploreMinLeadDays: number;
  /** Return legs resolved (via departure_token) per specific search. */
  flightsResolveReturns: number;
  timeoutMs: number;
  cacheTtlMinutes: { explore: number; flights: number; booking: number };
  currency: string;
  gl: string;
  hl: string;
  dataDir: string;
};

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getSerpApiConfig(env: NodeJS.ProcessEnv = process.env): SerpApiConfig {
  return {
    apiKey: env.SERPAPI_API_KEY?.trim() || undefined,
    monthlyLimit: int(env.SERPAPI_MONTHLY_LIMIT, 250, 0, 100000),
    allocations: {
      discovery: int(env.SERPAPI_BUDGET_DISCOVERY, 120, 0, 100000),
      interactive: int(env.SERPAPI_BUDGET_INTERACTIVE, 60, 0, 100000),
      accommodation: int(env.SERPAPI_BUDGET_ACCOMMODATION, 40, 0, 100000),
      testing: int(env.SERPAPI_BUDGET_TESTING, 30, 0, 100000),
    },
    reserveCredits: int(env.SERPAPI_RESERVE_CREDITS, 30, 0, 100000),
    dailyLimit: int(env.SERPAPI_DAILY_LIMIT, 30, 0, 10000),
    hourlyLimit: int(env.SERPAPI_HOURLY_LIMIT, 40, 1, 10000),
    maxCreditsPerSearch: int(env.SERPAPI_MAX_CREDITS_PER_SEARCH, 3, 1, 20),
    maxCreditsPerScan: int(env.SERPAPI_MAX_CREDITS_PER_SCAN, 15, 1, 100),
    exploreMaxOrigins: int(env.SERPAPI_EXPLORE_MAX_ORIGINS, 2, 1, 6),
    exploreMaxResults: int(env.SERPAPI_EXPLORE_MAX_RESULTS, 30, 5, 100),
    exploreMaxPrice: int(env.SERPAPI_EXPLORE_MAX_PRICE, 60000, 1000, 10000000),
    exploreMinLeadDays: int(env.SERPAPI_EXPLORE_MIN_LEAD_DAYS, 2, 0, 30),
    flightsResolveReturns: int(env.SERPAPI_FLIGHTS_RESOLVE_RETURNS, 1, 0, 5),
    timeoutMs: int(env.SERPAPI_TIMEOUT_MS, 40000, 5000, 120000),
    cacheTtlMinutes: {
      explore: int(env.SERPAPI_CACHE_TTL_EXPLORE_MINUTES, 360, 0, 7 * 24 * 60),
      flights: int(env.SERPAPI_CACHE_TTL_FLIGHTS_MINUTES, 60, 0, 24 * 60),
      booking: int(env.SERPAPI_CACHE_TTL_BOOKING_MINUTES, 20, 0, 24 * 60),
    },
    currency: env.SERPAPI_CURRENCY ?? "CZK",
    gl: env.SERPAPI_GL ?? "cz",
    hl: env.SERPAPI_HL ?? "en",
    dataDir: env.DISCOVERY_DATA_DIR ?? ".data",
  };
}
