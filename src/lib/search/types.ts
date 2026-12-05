import type { ProviderPrice } from "@/lib/pricing/providerPrice";
import type { CreditBudgetLike } from "@/lib/serpapi/client";
import type { ScheduleConstraints } from "./schedule";
import type { TripCostEstimate } from "@/lib/search/tripCost";
import type { DurationPolicy, DurationSource } from "@/lib/search/durationPolicy";
import type { ExploreScope } from "@/lib/search/regionScopes";

export type DatePrecision = "month" | "early-month" | "mid-month" | "late-month" | "month-transition" | "week" | "season" | "exact" | "relative";

// Confidence level for the data source behind a result.
//   official        — live data from an official airline or GDS API
//   official-test   — official API but test/sandbox environment
//   unofficial      — public endpoint not intended for third-party programmatic use
//   cached          — previously fetched official data, may be stale
//   search-only     — no price fetched; result is a manual verification link only
//   demo            — synthetic demo/mock data
//   user-verified   — price confirmed by user after manual check
export type SourceConfidence =
  | "official"
  | "official-test"
  | "unofficial"
  | "cached"
  | "search-only"
  | "demo"
  | "user-verified";

export type AirportCode =
  | "PRG"
  | "VIE"
  | "BRQ"
  | "PED"
  | "BTS"
  | "OSR"
  | "TFS"
  | "LPA"
  | "AGP"
  | "FNC"
  | "LCA"
  | "MLA"
  | "NCE"
  | "SPU"
  | "BCN"
  | "CPH"
  | "KTW";

export type OriginAirport = "PRG" | "VIE" | "BRQ" | "PED" | "BTS" | "OSR" | "KTW";
export type BaggageOption = "backpack" | "cabin" | "checked";
export type DestinationMode = "any" | "sea" | "warm" | "cityBreak";
export type LinkType = "exact" | "search" | "fallback";
export type ProviderName =
  | "skyscanner-live"
  | "skyscanner-indicative"
  | "duffel"
  | "kiwi"
  | "ryanair-deeplink"
  | "ryanair-unofficial"
  | "travelpayouts"
  | "serpapi-explore"
  | "serpapi-flights"
  | "serpapi-calendar"
  | "ignav"
  | "ignav-calendar"
  | "tripwise-catalogue"
  | "airline-search-link"
  | "open-meteo"
  | "mock";
export type ProviderMode = "verified" | "indicative" | "search" | "fallback" | "enrichment" | "demo" | "unofficial" | "search-only";
export type TravelSource = "Ryanair" | "Skyscanner" | "Kiwi" | "Mock" | "Duffel" | "Tripwise demo" | (string & {});
export type AvailabilityStatus = "verified" | "indicative" | "search" | "fallback" | "mock";
export type PriceStatus = "live" | "cached" | "estimated" | "unknown";
export type WeatherConfidence = "forecast" | "climate" | "unknown";
export type WeatherPreference = "no-rain" | "sunny" | "warm";

export type ProviderStatus = {
  name: ProviderName;
  configured: boolean;
  enabled: boolean;
  mode: ProviderMode;
  message?: string;
  diagnostics?: {
    keyLength?: number;
    envVarName?: string;
  };
};

export type ProviderRunStatus = {
  provider: ProviderName;
  status: "success" | "skipped" | "error" | "timeout";
  durationMs: number;
  resultCount: number;
  warningCount: number;
  errorMessage?: string;
  requestCount?: number;
  timeoutCount?: number;
  creditsUsed?: number;
  cacheHits?: number;
};

export type BudgetType = "flight" | "total" | "unknown";

/** Search request; the weekday / time / return-deadline fields come from ScheduleConstraints (lib/search/schedule.ts). */
export type TravelSearchRequest = ScheduleConstraints & {
  wish: string;
  origins: OriginAirport[];
  targetMonth?: number;
  dateFrom?: string;
  dateTo?: string;
  datePrecision?: DatePrecision;
  dateLabel?: string;
  minTemperatureC?: number;
  maxBudget?: number;
  budgetType?: BudgetType;
  minNights?: number;
  maxNights?: number;
  baggage: BaggageOption;
  avoidEarlyFlights: boolean;
  directOnly: boolean;
  /** Max connections per direction ("maximálně jeden přestup"); undefined = any. directOnly wins. */
  maxStops?: number;
  weekendOnly: boolean;
  destinationMode: DestinationMode;
  weatherPreference?: WeatherPreference;
  intent: "cheapest" | "value" | "comfort" | "weekend";
  /**
   * Optional breadth hint for discovery-style providers (e.g. Ryanair fare finder):
   * how many cheapest destinations per origin should be expanded into round trips.
   * Adapters clamp the value to a safe range. Undefined = adapter default.
   */
  maxDestinationsPerOrigin?: number;
  /** Specific destination airports parsed from the wish (e.g. "do Říma" → FCO,CIA). */
  destinationCodes?: string[];
  /** Destination country/region as a Google location kgmid (e.g. Itálie → /m/03rjj). */
  destinationAreaId?: string;
  /** Human label for destinationAreaId, e.g. "Itálie". */
  destinationAreaLabel?: string;
  /** Who is asking — drives the paid-API budget category. */
  purpose?: "interactive" | "discovery";
  /** Explore scope for flexible searches without a destination: Europe (default), anywhere or a world region ("Asie", "Karibik"). */
  exploreScope?: ExploreScope;
  /** Explore interest hint (beaches) for flexible searches. */
  exploreInterest?: "beaches";
  /** Upper bound on results kept by post-processing (default 12). */
  maxResults?: number;
  /** Skip reuse of fresh catalogue offers and query providers directly. */
  skipCatalogue?: boolean;
  /** True for scheduled (non-user) runs: no borrowing from other credit allocations. */
  automated?: boolean;
  /** Number of adult travellers (prices stay per person). */
  adults?: number;
  /** The party total a per-person budget was derived from ("pro dva do 20 000"), kept so the split can be undone. */
  budgetPartyTotal?: number;
  /**
   * Where minNights/maxNights come from: an explicit user requirement (wish
   * numbers, advanced filters, discovery profile), a weekend phrase, the
   * intent-based policy, or a cleared constraint. Explicit always wins.
   */
  durationSource?: DurationSource;
  /** Resolved duration policy (ideal vs. acceptable nights) — see durationPolicy.ts. */
  durationPolicy?: DurationPolicy;
  /** Server-side credit cap for this action — never accepted from HTTP input. */
  creditBudget?: CreditBudgetLike;
  assumptions?: string[];
  unsupportedConstraints?: string[];
};

export type TripSearchRequest = TravelSearchRequest;

/** Constraints the user can explicitly remove from a parsed wish (UI chips). */
export type ClearableConstraint = "budget" | "dates" | "length" | "destination" | "origins" | "weather" | "direct" | "stops" | "early" | "travellers" | "schedule";

/**
 * Input accepted by the search service.
 *  - `wish` is parsed into a request (Czech natural language).
 *  - Top-level request fields act as defaults; the wish wins over them.
 *  - `overrides` are applied *after* parsing and win over the wish
 *    (e.g. advanced filters or "count the budget as the whole trip").
 *  - `cleared` removes constraints the user dismissed in the UI even when the
 *    wish text still mentions them.
 */
export type SearchTripsInput = Partial<TravelSearchRequest> & {
  wish: string;
  overrides?: Partial<TravelSearchRequest>;
  cleared?: ClearableConstraint[];
};

export type ScoreBreakdown = {
  price: number;
  comfort: number;
  timing: number;
  risk: number;
  destinationValue: number;
};

export type FlightSegment = {
  origin: string;
  destination: string;
  departureDateTime: string;
  arrivalDateTime: string;
  carrierName?: string;
  flightNumber?: string;
  durationMinutes?: number;
};

/**
 * How much of a round trip is actually known:
 *  - price-only   — destination, dates and price (e.g. Google Travel Explore); no times/flight numbers
 *  - outbound-only — outbound segments known, return leg not resolved yet
 *  - complete     — outbound and return segments known
 */
export type ItineraryCompleteness = "price-only" | "outbound-only" | "complete";

export type ItineraryOption = {
  id: string;
  provider: ProviderName;
  providerResultId?: string;
  destination: string;
  country?: string;
  destinationAirportCode: string;
  destinationType: DestinationMode;
  destinationMode: DestinationMode;
  dates: {
    depart: string;
    return: string;
  };
  month: number;
  expectedTemperatureC?: number;
  expectedPrecipitationMmPerDay?: number;
  /** Average daily minimum temperature for the stay (forecast or multi-year history). */
  expectedMinTemperatureC?: number;
  /** Average sunshine hours per day for the stay. */
  expectedSunshineHoursPerDay?: number;
  /** Expected number of days with ≥ 1 mm precipitation during the stay. */
  expectedRainyDays?: number;
  /** Number of past years averaged for a "climate" weather estimate. */
  weatherSampleYears?: number;
  nights: number;
  origin: OriginAirport;
  originName?: string;
  totalPrice?: number;
  currency?: string;
  priceCzk?: number;
  priceStatus: PriceStatus;
  sourceConfidence?: SourceConfidence;
  airline: string;
  source: TravelSource;
  sourceUrl: string;
  deepLink?: string;
  linkType: LinkType;
  linkNote?: string;
  linkConfidence?: "high" | "medium" | "low";
  linkValidationStatus?: "untested" | "manual-ok" | "manual-broken" | "auto-ok" | "auto-failed";
  linkValidationNote?: string;
  linkLastValidatedAt?: string;
  availabilityStatus: AvailabilityStatus;
  availabilityNote?: string;
  weatherConfidence?: WeatherConfidence;
  passengers?: number;
  isReturn?: boolean;
  segments: FlightSegment[];
  outboundSegments: FlightSegment[];
  inboundSegments: FlightSegment[];
  departureTime: string;
  returnTime: string;
  baggageIncluded?: BaggageOption[];
  direct: boolean;
  /** Connections per direction when the provider states it (Google Travel Explore). */
  stops?: number;
  /** One-way flight time in minutes when the provider states it (Google Travel Explore). */
  flightDurationMinutes?: number;
  layoverHours?: number;
  weekendFit: number;
  destinationValue: number;
  reliability: number;
  score?: number;
  scoreBreakdown?: ScoreBreakdown;
  explanation?: string;
  warnings?: string[];
  relaxationReasons?: string[];
  /** Weekday / time / return-deadline checks that are unverified (times unknown) or soft misses — shown on the card. */
  scheduleNotes?: string[];
  /** Set when the Calendar date optimiser added this date (why it was searched). */
  optimizedReason?: string;
  /** 0–1 fit of the stay length to the request's duration policy (ranking only). */
  durationSuitability?: number;
  isSandbox?: boolean;
  /** Defaults to "complete" for legacy providers that always return both legs. */
  completeness?: ItineraryCompleteness;
  /** When the source produced the price (e.g. SerpApi search processed_at). */
  sourceDataAt?: string;
  /** When Tripwise last confirmed this price (set for offers reused from the catalogue). */
  checkedAt?: string;
  /** Price as returned by the provider before CZK normalisation and the per-person split. */
  originalPrice?: ProviderPrice;
  /** Public (non-API) links, safe for the browser. */
  publicLinks?: { googleFlights?: string; googleExplore?: string };
  tripCostEstimate?: TripCostEstimate;
  totalTripEstimateCzk?: number;
};

export type ProviderSearchResult = {
  provider: ProviderName;
  status: "success" | "skipped" | "error" | "timeout";
  results: ItineraryOption[];
  warnings: string[];
  errorMessage?: string;
  durationMs?: number;
  requestCount?: number;
  timeoutCount?: number;
  /** Paid credits consumed by this provider run (SerpApi). */
  creditsUsed?: number;
  /** Responses served from cache (no credit). */
  cacheHits?: number;
};

export type PostProcessDiagnostics = {
  totalFromProviders: number;
  afterHardFilters: number;
  afterDedup: number;
  afterDominated: number;
  displayed: number;
  filteredOutCounts: {
    overFlightBudget: number;
    overTotalBudget: number;
    wrongOrigin: number;
    wrongTripLength: number;
    tooManyTransfers: number;
    tooCold: number;
    destinationMismatch: number;
  };
  unknownCurrencyCount: number;
  budgetType?: BudgetType;
};

export type SearchResponse = {
  parsedRequest: TravelSearchRequest;
  appliedFilters: TravelSearchRequest;
  exactResults: ItineraryOption[];
  indicativeResults: ItineraryOption[];
  relaxedResults: ItineraryOption[];
  results: ItineraryOption[];
  noActiveFlightProviders: boolean;
  providerStatuses: ProviderStatus[];
  providerRunStatuses: ProviderRunStatus[];
  providerWarnings: string[];
  assumptions: string[];
  unsupportedConstraints: string[];
  relaxationMessages: string[];
  featured: {
    bestValue?: ItineraryOption;
    cheapest?: ItineraryOption;
    mostComfortable?: ItineraryOption;
    bestWeekend?: ItineraryOption;
  };
  postProcessDiagnostics?: PostProcessDiagnostics;
  sandboxResults: ItineraryOption[];
  searchOnlyResults: ItineraryOption[];
  offTopicResults: ItineraryOption[];
  weatherDiagnostics?: {
    enrichedCount: number;
    forecastCount: number;
    climateCount: number;
    unknownCount: number;
    tempPenaltyCount: number;
    rainPenaltyCount: number;
  };
  tripCostDiagnostics?: {
    estimatedCount: number;
  };
  destinationDiagnostics?: {
    intent: string;
    exactMatchCount: number;
    offTopicCount: number;
    unknownDestinationCount: number;
    mismatchCount: number;
  };
  earlyDepartureCount?: number;
  ryanairDiagnostics?: {
    resultCount: number;
    withVerificationUrl: number;
    earlyDepartureCount: number;
    offTopicCount: number;
    requestCount: number;
    timeoutCount: number;
  };
  /** Paid-API routing diagnostics (never contains credentials). */
  serpapiDiagnostics?: SerpApiSearchDiagnostics;
  /** Google Flights Calendar date optimiser (feature-flagged) — what it did and why. */
  dateOptimizerDiagnostics?: DateOptimizerDiagnostics;
  /**
   * Real priced offers that match everything except the requested length.
   * Not shown as matches; they keep feeding the catalogue so short (or long)
   * real offers are never lost.
   */
  catalogueOnlyResults?: ItineraryOption[];
  searchDiagnostics?: {
    pricedResultCount: number;
    searchOnlyCandidateCount: number;
    finalDisplayedResultCount: number;
  };
};

export type SerpApiSearchDiagnostics = {
  strategy: "specific" | "flexible";
  provider?: "serpapi-explore" | "serpapi-flights";
  /** Results of the primary provider that satisfy the requested length (drives the fallback). */
  relevantCount?: number;
  servedFromCatalogue: boolean;
  catalogueMatches: number;
  creditsUsed: number;
  cacheHits: number;
  fallbackUsed: boolean;
  blockedReason?: string;
  notes: string[];
  /**
   * The whole search action measured on its shared credit budget: provider call,
   * return legs and the date optimiser together (telemetry; filled at the end).
   */
  action?: { credits: number; requests: number; cacheHits: number };
};

export type DateOptimizerDiagnostics = {
  enabled: boolean;
  /** Why the optimiser did (not) run — deterministic trigger outcome. */
  trigger: "disabled" | "not-needed" | "no-candidates" | "budget" | "ran";
  routes: Array<{ origin: string; destination: string; nights: number; from: string; to: string; reason: string; outcome: "ok" | "empty" | "cache" | "error" | "skipped"; offers: number; note?: string }>;
  creditsUsed: number;
  cacheHits: number;
  notes: string[];
};
