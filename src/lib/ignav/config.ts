/**
 * Ignav settings (server-only, read from the environment).
 *
 *  IGNAV_API_KEY                   API key (X-Api-Key header). Never logged, never sent to the browser.
 *  IGNAV_ENABLED                   opt-in switch (default false). Ignav bills per successful request
 *                                  after a one-time free allowance, so a key alone does not enable it.
 *  IGNAV_MARKET                    2-letter pricing market (default CZ → prices in CZK).
 *  IGNAV_MAX_REQUESTS_PER_SEARCH   requests one user search may make (default 3; 1–6):
 *                                  one cheapest-dates calendar + exact round-trip searches.
 *  IGNAV_TIMEOUT_MS                per-request timeout (default 20 000; 5 000–60 000).
 */
export type IgnavConfig = {
  apiKey?: string;
  enabled: boolean;
  market: string;
  maxRequestsPerSearch: number;
  timeoutMs: number;
};

function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getIgnavConfig(env: NodeJS.ProcessEnv = process.env): IgnavConfig {
  const market = (env.IGNAV_MARKET ?? "").trim().toUpperCase();
  return {
    apiKey: env.IGNAV_API_KEY?.trim() || undefined,
    enabled: env.IGNAV_ENABLED === "true",
    market: /^[A-Z]{2}$/.test(market) ? market : "CZ",
    maxRequestsPerSearch: boundedInt(env.IGNAV_MAX_REQUESTS_PER_SEARCH, 3, 1, 6),
    timeoutMs: boundedInt(env.IGNAV_TIMEOUT_MS, 20_000, 5_000, 60_000),
  };
}

/** Usable only with a key and the explicit opt-in. */
export function isIgnavActive(config: Pick<IgnavConfig, "apiKey" | "enabled">): boolean {
  return config.enabled && Boolean(config.apiKey);
}
