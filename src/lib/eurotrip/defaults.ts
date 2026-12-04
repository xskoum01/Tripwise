/**
 * The single source of truth for Eurotrip search defaults and limits — read by
 * the form (initial state, input bounds, summary), the request validation
 * (server and client) and the route planner. Pure and client-safe.
 */

export type EurotripDateMode = "next3" | "month" | "range";

/** Soft ranking preference — never a filter. */
export type EurotripStyle = "any" | "cities" | "sea" | "mix";

export const EUROTRIP_STYLE_OPTIONS: ReadonlyArray<{ id: EurotripStyle; label: string }> = [
  { id: "any", label: "Překvap mě" },
  { id: "cities", label: "Města a památky" },
  { id: "sea", label: "Moře a slunce" },
  { id: "mix", label: "Od každého něco" },
];

export const EUROTRIP_LIMITS = {
  /** Total trip length in nights. */
  nights: { min: 3, max: 30 },
  /** Visited destinations (home airports never count). `max` is the product ceiling; see `supportedMaxDestinations`. */
  destinations: { min: 2, max: 6 },
  minNightsPerStop: { min: 1, max: 5 },
  /** Sanity bound of the optional flight budget (per person, CZK) — not a hidden default. */
  budgetMaxCzk: 1_000_000,
  /** Length of the rolling "Kdykoliv" window in calendar months. */
  rollingMonths: 3,
} as const;

export const EUROTRIP_DEFAULTS = {
  dateMode: "next3" as EurotripDateMode,
  nights: { min: 7, max: 14 },
  destinations: { min: 2, max: 4 },
  minNightsPerStop: 2,
  preferDirect: true,
  style: "any" as EurotripStyle,
} as const;

/**
 * The most destinations the planner completes reliably within one search's
 * credit cap. A route with N stops needs N one-way overviews (the first one
 * from home) plus one lookup of the flight home; one more credit is kept as
 * slack for an empty provider answer. Default cap 6 → 4 destinations,
 * cap 8 or more → 6 (the product ceiling).
 */
export function supportedMaxDestinations(creditsPerSearch: number): number {
  const { min, max } = EUROTRIP_LIMITS.destinations;
  return Math.max(min, Math.min(max, Math.floor(creditsPerSearch) - 2));
}

/** Default destination range for a given supported maximum. */
export function defaultDestinations(maxSupported: number): { min: number; max: number } {
  return { min: EUROTRIP_DEFAULTS.destinations.min, max: Math.min(EUROTRIP_DEFAULTS.destinations.max, maxSupported) };
}
