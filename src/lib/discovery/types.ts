import type { ProviderPrice } from "@/lib/pricing/providerPrice";
import type { DestinationCategory } from "@/lib/destinations/profiles";
import type {
  AvailabilityStatus,
  FlightSegment,
  ItineraryCompleteness,
  LinkType,
  OriginAirport,
  PriceStatus,
  ProviderName,
  SourceConfidence,
  WeatherConfidence,
} from "@/lib/search/types";
import type { TripCostEstimate } from "@/lib/search/tripCost";
import type { StepHistory } from "./profileRotation";
import type { StepYieldHistory } from "./stepYield";
import type { SupplementId, SupplementRunSummary } from "./supplements/types";

/** How an offer entered the catalogue. */
export type DiscoverySource = "scan" | "search";

/**
 * One observed price of an offer (scan or user search). `at` is when the
 * provider produced the price (a re-served cached answer keeps its original
 * time). Provenance fields are optional: observations stored before
 * 2026-12-04 lack them and are not used for like-for-like itinerary history.
 */
export type PriceObservation = {
  at: string; // ISO 8601
  /** Per person, CZK (the catalogue invariant). */
  priceCzk: number;
  source: DiscoverySource;
  provider?: ProviderName;
  completeness?: ItineraryCompleteness;
};

export type OfferWeather = {
  maxTempC?: number;
  minTempC?: number;
  precipitationMmPerDay?: number;
  sunshineHoursPerDay?: number;
  rainyDays?: number;
  confidence: WeatherConfidence;
  sampleYears?: number;
};

export type OfferFlight = {
  airline: string;
  direct: boolean;
  outbound: FlightSegment[];
  inbound: FlightSegment[];
  departureTime: string;
  returnTime: string;
  baggageIncluded?: string[];
  /** price-only (Explore), outbound-only, or complete (both legs known). Missing = complete (legacy). */
  completeness?: ItineraryCompleteness;
  /** Connections per direction when the provider stated it (Explore); missing on older offers. */
  stops?: number;
  /** One-way flight time in minutes when the provider stated it (Explore); missing on older offers. */
  durationMinutes?: number;
};

export type OfferSource = {
  provider: ProviderName;
  sourceName: string;
  sourceConfidence?: SourceConfidence;
  availabilityStatus: AvailabilityStatus;
  priceStatus: PriceStatus;
  /** Best link the provider gave us (exact offer, search page or homepage). */
  url: string;
  /** Public Google links (never SerpApi/API URLs). */
  links?: { googleFlights?: string; googleExplore?: string };
  /** When the provider produced the price (e.g. SerpApi processed_at). */
  sourceDataAt?: string;
  linkType: LinkType;
  linkNote?: string;
  availabilityNote?: string;
  warnings: string[];
};

/**
 * A real, priced round trip stored in the discovery catalogue.
 * Never created from mock, sandbox or search-only results.
 */
export type CatalogueOffer = {
  id: string;
  origin: OriginAirport;
  originCity: string;
  destinationCode: string;
  city: string;
  country: string;
  categories: DestinationCategory[];
  airportNote?: string;
  departDate: string; // YYYY-MM-DD
  returnDate: string; // YYYY-MM-DD
  nights: number;
  priceCzk: number;
  /** Provider amount before the per-person split (`passengers` says how many it covers). */
  originalPrice?: ProviderPrice;
  totalTripEstimateCzk?: number;
  costEstimate?: TripCostEstimate;
  weather?: OfferWeather;
  flight: OfferFlight;
  source: OfferSource;
  discoveredVia: DiscoverySource[];
  firstSeenAt: string;
  lastCheckedAt: string;
  /** Hard expiry: after this moment the offer is hidden from discovery. */
  expiresAt: string;
  priceHistory: PriceObservation[];
};

export type ScanProfile = {
  id: string;
  label: string;
  origins: OriginAirport[];
  dateFrom: string;
  dateTo: string;
  minNights: number;
  maxNights: number;
};

export type ScanProfileResult = {
  profileId: string;
  label: string;
  status: "ok" | "partial" | "failed" | "skipped";
  realOffers: number;
  /** Credits this step charged against the per-scan cap (SerpApi plan only). */
  charged?: number;
  /** New / re-confirmed catalogue offers from this step. */
  added?: number;
  updated?: number;
  message?: string;
  providerStatuses: Array<{ provider: ProviderName; status: string; resultCount: number }>;
};

export type ScanSummary = {
  id: string;
  startedAt: string;
  finishedAt: string;
  status: "ok" | "partial" | "failed";
  profiles: ScanProfileResult[];
  added: number;
  updated: number;
  expired: number;
  pruned: number;
  activeAfterScan: number;
  message?: string;
};

export type CatalogueState = {
  version: 1;
  offers: CatalogueOffer[];
  lastScan?: ScanSummary;
  scanLock?: { startedAt: string };
  /** When each discovery step last ran — drives the long-haul rotation. Missing in older files. */
  stepHistory?: StepHistory;
  /** What each SerpApi discovery step returned (bounded) — drives deferral of persistently empty steps. Missing in older files. */
  stepYield?: StepYieldHistory;
  /** Last run of each supplementary discovery source (manual, cooldown-guarded). Missing in older files. */
  supplementRuns?: Partial<Record<SupplementId, SupplementRunSummary>>;
};

export type OfferFreshness = "fresh" | "aging" | "stale" | "expired";
