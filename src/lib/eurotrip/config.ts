import { supportedMaxDestinations } from "./defaults";

/**
 * Eurotrip configuration (server side). Every limit is an environment
 * variable; the credit cap per search is clamped to a hard maximum so a
 * misconfiguration can never let one click burn the monthly quota.
 */

export const EUROTRIP_HARD_MAX_CREDITS = 10;

export type EurotripConfig = {
  /** Feature flag for the UI and APIs (default on). */
  enabled: boolean;
  /** Paid SerpApi searches one Eurotrip search may trigger (default 6, hard maximum 10). */
  maxCreditsPerSearch: number;
  /** Frontier cities kept per planning stage. */
  beamWidth: number;
  /** Home airports whose first-leg overview may be a paid request per search (cached overviews are always used). */
  maxOrigins: number;
  /** Minimum great-circle distance between consecutive stops (km). */
  minHopKm: number;
  /** Legs longer than this (door to door) are dropped as impractical. */
  maxLegMinutes: number;
  /** A stored itinerary expires this long after its last price check. */
  ttlHours: number;
  /** Legs departing sooner than this are dropped (too late to plan) — SERPAPI_EXPLORE_MIN_LEAD_DAYS. */
  minDaysAhead: number;
  dataDir: string;
};

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getEurotripConfig(env: NodeJS.ProcessEnv = process.env): EurotripConfig {
  return {
    enabled: env.EUROTRIP_ENABLED?.toLowerCase() !== "false",
    maxCreditsPerSearch: int(env.EUROTRIP_MAX_CREDITS_PER_SEARCH, 6, 1, EUROTRIP_HARD_MAX_CREDITS),
    beamWidth: int(env.EUROTRIP_BEAM_WIDTH, 2, 1, 3),
    maxOrigins: int(env.EUROTRIP_MAX_ORIGINS, 2, 1, 4),
    minHopKm: int(env.EUROTRIP_MIN_HOP_KM, 300, 0, 2000),
    maxLegMinutes: int(env.EUROTRIP_MAX_LEG_MINUTES, 600, 120, 1440),
    ttlHours: int(env.EUROTRIP_TTL_HOURS, 72, 1, 24 * 14),
    minDaysAhead: int(env.SERPAPI_EXPLORE_MIN_LEAD_DAYS, 2, 0, 30),
    dataDir: env.DISCOVERY_DATA_DIR ?? ".data",
  };
}

/** Most destinations the planner supports within this configuration's credit cap. */
export function eurotripMaxDestinations(env: NodeJS.ProcessEnv = process.env): number {
  return supportedMaxDestinations(getEurotripConfig(env).maxCreditsPerSearch);
}

/** Live search needs the feature, a SerpApi key and SerpApi not switched off. */
export function isEurotripLiveSearchAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return getEurotripConfig(env).enabled && Boolean(env.SERPAPI_API_KEY?.trim()) && env.SERPAPI_ENABLED !== "false";
}
