/**
 * Travelpayouts settings (server-only, read from the environment).
 *
 *  TRAVELPAYOUTS_MAX_AGE_HOURS        cached prices older than this are dropped (default 72 h; 6–168).
 *  TRAVELPAYOUTS_CATALOGUE_ENABLED    allow cached Travelpayouts prices into the shared catalogue
 *                                     (default false — the Data API terms do not expressly permit
 *                                     storing or redistributing results; see docs/TRAVELPAYOUTS.md).
 *  TRAVELPAYOUTS_DISCOVERY_ENABLED    allow the manual Travelpayouts discovery supplement
 *                                     (default false; also needs TRAVELPAYOUTS_CATALOGUE_ENABLED).
 *  TRAVELPAYOUTS_DISCOVERY_MONTHS     departure months per run, from the current one (default 3; 1–6).
 *  TRAVELPAYOUTS_DISCOVERY_PER_ORIGIN offers kept per departure airport and run (default 20; 1–60).
 *  TRAVELPAYOUTS_DISCOVERY_PER_DESTINATION  dates kept per destination (default 2; 1–5).
 *  TRAVELPAYOUTS_DISCOVERY_COOLDOWN_MINUTES minimum pause between runs (default 360; 30–10080).
 */
export type TravelpayoutsDiscoveryConfig = {
  enabled: boolean;
  months: number;
  perOrigin: number;
  perDestination: number;
  cooldownMinutes: number;
};

export type TravelpayoutsConfig = {
  maxAgeHours: number;
  catalogueEnabled: boolean;
  discovery: TravelpayoutsDiscoveryConfig;
};

function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getTravelpayoutsConfig(env: NodeJS.ProcessEnv = process.env): TravelpayoutsConfig {
  return {
    maxAgeHours: boundedInt(env.TRAVELPAYOUTS_MAX_AGE_HOURS, 72, 6, 168),
    catalogueEnabled: env.TRAVELPAYOUTS_CATALOGUE_ENABLED === "true",
    discovery: {
      enabled: env.TRAVELPAYOUTS_DISCOVERY_ENABLED === "true",
      months: boundedInt(env.TRAVELPAYOUTS_DISCOVERY_MONTHS, 3, 1, 6),
      perOrigin: boundedInt(env.TRAVELPAYOUTS_DISCOVERY_PER_ORIGIN, 20, 1, 60),
      perDestination: boundedInt(env.TRAVELPAYOUTS_DISCOVERY_PER_DESTINATION, 2, 1, 5),
      cooldownMinutes: boundedInt(env.TRAVELPAYOUTS_DISCOVERY_COOLDOWN_MINUTES, 360, 30, 10080),
    },
  };
}
