/**
 * Travelpayouts settings (server-only, read from the environment).
 *
 *  TRAVELPAYOUTS_MAX_AGE_HOURS        cached prices older than this are dropped (default 72 h; 6–168).
 *  TRAVELPAYOUTS_CATALOGUE_ENABLED    allow cached Travelpayouts prices into the shared catalogue
 *                                     (default false — the Data API terms do not expressly permit
 *                                     storing or redistributing results; see docs/TRAVELPAYOUTS.md).
 */
export type TravelpayoutsConfig = {
  maxAgeHours: number;
  catalogueEnabled: boolean;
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
  };
}
