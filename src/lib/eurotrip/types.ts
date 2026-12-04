import type { ProviderPrice } from "@/lib/pricing/providerPrice";
import type { EurotripStyle } from "./defaults";
import type { FlightSegment } from "@/lib/search/types";

/**
 * Eurotrip — one holiday, several countries, built from independent one-way
 * tickets (Prague → Barcelona → Milan → Prague). Client-safe types only.
 *
 * The model is deliberately independent of the round-trip discovery catalogue:
 * a Eurotrip is an ordered list of dated one-way legs plus the stays between them.
 */

export type DateWindow = { from: string; to: string }; // YYYY-MM-DD, inclusive

export type LegSource = "google-explore" | "google-calendar" | "google-flights" | "fixture";

/** How much of a leg is known: Explore/Calendar give a price only; Google Flights gives the concrete flight. */
export type LegCompleteness = "price-only" | "complete";

export type LegPriceObservation = { at: string; priceCzk: number; source: LegSource };

export type EurotripLeg = {
  from: string; // IATA
  to: string; // IATA
  /** Local departure date (YYYY-MM-DD). */
  date: string;
  /** Local arrival date when known from the flight segments (overnight flights). */
  arrivalDate?: string;
  /** Price per person in CZK. */
  priceCzk: number;
  /** Price exactly as the provider returned it (total for the queried passengers). */
  originalPrice: ProviderPrice;
  stops?: number;
  durationMin?: number;
  airline?: string;
  source: LegSource;
  /** When the provider produced the price (ISO). */
  observedAt: string;
  completeness: LegCompleteness;
  /** Concrete flight segments — only for "complete" legs. */
  segments?: FlightSegment[];
  /** Destination display hints from the provider (used only when our own metadata lacks the airport). */
  toCity?: string;
  toCountry?: string;
  toCoords?: { lat: number; lng: number };
  priceHistory?: LegPriceObservation[];
};

export type Stay = {
  code: string; // IATA of the airport the traveller arrives at and leaves from
  city: string;
  country: string;
  /** Check-in = actual arrival date. */
  arriveDate: string;
  /** Check-out = onward departure date. */
  departDate: string;
  nights: number;
};

export type EurotripRole = "recommended" | "cheapest" | "experience";

export type EurotripMetrics = {
  flightTotalCzk: number;
  /** Flights + accommodation + transfers per person (estimate). */
  estimatedTotalCzk: number;
  countries: number;
  flights: number;
  totalNights: number;
  travelMinutes?: number;
  directShare: number;
  appeal: number; // 0..1
  stayBalance: number; // 0..1
  geoEfficiency: number; // 0..1
  routeKm?: number;
  returnToOrigin: boolean;
};

export type CostLine = { label: string; valueCzk: number; note?: string };

export type EurotripItinerary = {
  /** Stable id: hash of the ordered legs (from, to, date). Same legs → same id. */
  id: string;
  origin: string;
  returnAirport: string;
  legs: EurotripLeg[];
  stays: Stay[];
  startDate: string;
  endDate: string;
  metrics: EurotripMetrics;
  costLines: CostLine[];
  /** Notes about weaker spots of the itinerary (short stays, unverified legs). */
  warnings: string[];
};

export type EurotripSearchRequest = {
  /** Selected home airports — every one may be the first departure and the final return airport. */
  origins: string[];
  /** The first flight departs within this window. */
  departureWindow: DateWindow;
  /** The whole trip (incl. the flight home) must be over by this date. */
  latestReturn?: string;
  /** Total trip length in nights (first departure → return flight). */
  nights: { min: number; max: number };
  /** Visited destinations (home airports never count). */
  destinations: { min: number; max: number };
  /** Strict maximum of all one-way tickets per person incl. the flight home; undefined = no limit. */
  maxFlightBudgetPerPerson?: number;
  requiredDestination?: string;
  minNightsPerStop: number;
  /** Soft preference (ranking only). */
  preferDirect: boolean;
  /** Soft preference (ranking only). */
  style: EurotripStyle;
};

export type EurotripCard = { roles: EurotripRole[]; itinerary: EurotripItinerary };

export type EurotripDiagnostics = {
  creditsUsed: number;
  creditCap: number;
  providerCalls: number;
  cacheHits: number;
  stoppedReason?: string;
  log: string[];
  /** Complete journeys the planner found (before choosing the cards shown). */
  completeRoutes?: number;
  /** Partial routes evaluated as candidates for a flight home. */
  partialRoutes?: number;
};

export type EurotripSearchStatus = "ok" | "partial" | "empty";

export type EurotripSearchResult = {
  status: EurotripSearchStatus;
  /** Czech, user-facing summary when something limited the search. */
  message?: string;
  cards: EurotripCard[];
  searchedAt: string;
  /** Which selected home airports the first flights were searched from (user-facing, no credit wording). */
  coverage?: EurotripCoverage;
  /** Admin only (development) — never shown to regular users. */
  diagnostics?: EurotripDiagnostics;
};

export type EurotripCoverage = {
  /** First flights searched now. */
  searched: string[];
  /** First flights served from a recent search (no new request). */
  cached: string[];
  /** Not searched as a departure airport this time (still allowed for the flight home). */
  skipped: string[];
};
