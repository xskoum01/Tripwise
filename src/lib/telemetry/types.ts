/**
 * Search telemetry — privacy-conscious, bounded diagnostics about what each
 * user action cost and returned. No identities, no free text: a wish is stored
 * only as the categories of constraints it produced ("dates:exact",
 * "budget:trip", …), never as words.
 *
 * Purpose: measure how often the catalogue answers without a paid request, the
 * cache-hit rate and the real paid credits per action, so the API economics can
 * be modelled on measured usage instead of assumptions.
 */

export type TelemetryKind = "search" | "eurotrip" | "discovery" | "watch";

type Base = {
  /** Random id of this event (not linked to a user). */
  id: string;
  at: string;
  kind: TelemetryKind;
  durationMs: number;
  /** Paid SerpApi credits charged by this action (cache hits and errored searches excluded). */
  paidCredits: number;
  /** Responses served from Tripwise's cache or a shared in-flight request. */
  cacheHits: number;
  /** Requests that actually went to a paid provider (≥ paidCredits: errored ones included). */
  providerRequests: number;
};

/** How a search was answered. */
export type SearchServedFrom =
  /** Only catalogue offers, no paid request at all. */
  | "catalogue"
  /** Catalogue answered, the date optimiser still paid for a calendar lookup. */
  | "catalogue+calendar"
  /** Paid provider data (possibly partly from cache). */
  | "provider"
  /** Provider responses entirely from cache (no credit). */
  | "cache"
  /** Fallback providers (SerpApi unavailable or too few results). */
  | "fallback"
  /** Nothing could be asked (budget blocked, not configured). */
  | "none";

export type SearchTelemetry = Base & {
  kind: "search";
  /** "specific" — named destination (Google Flights); "flexible" — Explore. */
  category: "specific" | "flexible";
  /** Effective constraint categories (normalised, no free text). */
  constraints: string[];
  servedFrom: SearchServedFrom;
  /** User asked for live prices ("Hledat naživo"). */
  forcedRefresh: boolean;
  catalogueMatches: number;
  /** Results shown as matches. */
  relevantResults: number;
  /** Shown results by data completeness. */
  completeness: { complete: number; outboundOnly: number; priceOnly: number };
  /** Distinct destinations among the shown results. */
  destinations: number;
  /** Fresh external data was required (the catalogue was insufficient). */
  freshDataNeeded: boolean;
  emptyReason?: "no-offers" | "budget-blocked" | "provider-failed" | "constraints";
  providerFailure?: string;
};

export type EurotripTelemetry = Base & {
  kind: "eurotrip";
  selectedAirports: number;
  destinations: { min: number; max: number };
  nights: { min: number; max: number };
  /** Home airports whose first-leg overview was paid for / served from cache / skipped. */
  airports: { searched: number; cached: number; skipped: number };
  completeRoutes: number;
  partialRoutes: number;
  creditCap: number;
  /** "complete" | "credit_cap" | "budget_blocked" | "provider" … (planner stop code). */
  termination: string;
};

export type DiscoveryTelemetry = Base & {
  kind: "discovery";
  steps: number;
  skippedSteps: number;
  newOffers: number;
  updatedOffers: number;
  newDestinations: number;
  /** Re-confirmations of an already known offer by a response that was itself a cache replay. */
  duplicateObservations: number;
  countries: number;
  longHaulOffers: number;
};

export type WatchTelemetry = Base & {
  kind: "watch";
  rules: number;
  matchingOffers: number;
  events: number;
};

export type TelemetryEvent = SearchTelemetry | EurotripTelemetry | DiscoveryTelemetry | WatchTelemetry;

/** Monthly totals per kind — survive the event cap. */
export type TelemetryTotals = Record<string, Record<TelemetryKind, { actions: number; paidCredits: number; cacheHits: number; providerRequests: number; zeroCredit: number }>>;

export type TelemetryDocument = { version: 1; events: TelemetryEvent[]; totals: TelemetryTotals };

/** At most this many events are kept (newest first); monthly totals keep counting. */
export const TELEMETRY_MAX_EVENTS = 1000;
