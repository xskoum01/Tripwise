import { getServerEnv, type ServerEnv } from "@/lib/config/env";
import { getDestinationModes } from "@/lib/search/destinations";
import { getProviderStatuses } from "@/lib/providers/status";
import { enrichWeather } from "@/lib/weather/openMeteoService";
import { DuffelAdapter } from "./adapters/duffelAdapter";
import { KiwiAdapter } from "./adapters/kiwiAdapter";
import { MockTravelAdapter } from "./adapters/mockAdapter";
import { RyanairDeepLinkAdapter } from "./adapters/ryanairDeepLinkAdapter";
import { RyanairUnofficialAdapter } from "./adapters/ryanairUnofficialAdapter";
import { SearchOnlyAirlineAdapter } from "./adapters/searchOnlyAirlineAdapter";
import { SkyscannerIndicativeAdapter } from "./adapters/skyscannerIndicativeAdapter";
import { SkyscannerLiveAdapter } from "./adapters/skyscannerLiveAdapter";
import { TravelpayoutsAdapter } from "./adapters/travelpayoutsAdapter";
import { IgnavAdapter } from "./adapters/ignavAdapter";
import { getIgnavConfig } from "@/lib/ignav/config";
import { SerpApiExploreAdapter } from "./adapters/serpapiExploreAdapter";
import { SerpApiFlightsAdapter } from "./adapters/serpapiFlightsAdapter";
import { activeOffers } from "@/lib/discovery/catalogue";
import { isSupplementaryProvider } from "@/lib/discovery/sourcePolicy";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { checkSchedule, hasSchedule, latestDepartureFor, scheduleRank, tripTimesFrom } from "./schedule";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import { itineraryFromOffer, offerMatchesRequest } from "@/lib/discovery/reuse";
import { CreditBudget } from "@/lib/serpapi/budget";
import { getDateOptimizerConfig, type DateOptimizerConfig } from "@/lib/dateOptimizer/config";
import { runDateOptimizer, type CalendarSource } from "@/lib/dateOptimizer/optimizer";
import { planDateOptimization, policyOf, suitabilityOf } from "@/lib/dateOptimizer/plan";
import { calendarRouteDateFinder } from "@/lib/dateOptimizer/routeDates";
import { serpApiCalendarSource } from "@/lib/dateOptimizer/serpapiCalendarSource";
import { isRecommendedStay, spansWeekend, usableDestinationHours } from "./durationPolicy";
import { getSerpApiClient } from "@/lib/serpapi/client";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { exploreDurationForRequest } from "@/lib/serpapi/searchParams";
import { matchesExploreScope } from "./regionScopes";
import { errorProviderResult, type TravelSourceAdapter } from "./adapters/baseAdapter";
import { parseTravelWish, tripLengthFromWish, withDurationPolicy } from "./parseTravelWish";
import { normalizeCurrency, postProcessResults } from "./postProcessResults";
import { buildProviderLink } from "./providerLinks";
import { withoutClearedFields } from "./constraintFields";
import { scoreItinerary } from "./scoring";
import { estimateTripTotalCost } from "@/lib/search/tripCost";
import type {
  ClearableConstraint,
  DateOptimizerDiagnostics,
  ItineraryOption,
  LinkType,
  ProviderRunStatus,
  ProviderSearchResult,
  SearchResponse,
  SearchTripsInput,
  SerpApiSearchDiagnostics,
  TravelSearchRequest,
} from "./types";

const providerTimeoutMs = 8000;

const unconfiguredProviderWarnings: Partial<Record<TravelSourceAdapter["name"], string>> = {
  "skyscanner-live": "Skyscanner není nakonfigurovaný. Přidej SKYSCANNER_API_KEY do .env.local.",
  "skyscanner-indicative": "Skyscanner není nakonfigurovaný. Přidej SKYSCANNER_API_KEY do .env.local.",
  duffel: "Duffel není nakonfigurovaný. Přidej DUFFEL_ACCESS_TOKEN do .env.local.",
  kiwi: "Kiwi/Tequila není nakonfigurované. Přidej KIWI_API_KEY nebo TEQUILA_API_KEY do .env.local a restartuj dev server.",
  "ryanair-unofficial": "Neoficiální Ryanair zdroj je vypnutý. Nastav ENABLE_RYANAIR_UNOFFICIAL_PROVIDER=true pro osobní použití.",
  travelpayouts: "Travelpayouts (Aviasales) není nakonfigurovaný. Přidej TRAVELPAYOUTS_API_TOKEN do .env.local.",
  ignav: "Ignav není zapnutý. Nastav IGNAV_API_KEY a IGNAV_ENABLED=true.",
};

// Provider priority for personal low-cost trip hunting:
//   1. Personal/unofficial low-cost sources (ryanair-unofficial) — highest discovery value
//   2. Deep-link search helpers (ryanair-deeplink)
//   3. Verified commercial APIs (duffel live, kiwi, skyscanner)
//   4. Development/test sources (duffel test, mock) — excluded from primary by default
/** Free / local helpers that never cost credits: airline search links (+ demo data when enabled). */
function localAdapters(env: ServerEnv): TravelSourceAdapter[] {
  const adapters: TravelSourceAdapter[] = [new RyanairDeepLinkAdapter()];
  if (env.enableMockProvider) adapters.push(new MockTravelAdapter());
  // Search-only adapter runs last; its results are separated before scoring
  adapters.push(new SearchOnlyAirlineAdapter(env.enableAirlineSearchLinks));
  return adapters;
}

/** Existing priced providers — the fallback chain when SerpApi is unavailable or insufficient. */
function fallbackAdapters(env: ServerEnv): TravelSourceAdapter[] {
  return [
    // Personal low-cost providers first
    new RyanairUnofficialAdapter(env),
    // Cached multi-airline prices (official free API)
    new TravelpayoutsAdapter(env),
    // Live exact searches + date calendar for a specific destination (opt-in, billed per request)
    new IgnavAdapter(getIgnavConfig()),
    // Commercial APIs
    new KiwiAdapter(env),
    new SkyscannerLiveAdapter(env),
    new SkyscannerIndicativeAdapter(env),
    new DuffelAdapter(env),
  ];
}

const MIN_PRIMARY_RESULTS = 3;
const CATALOGUE_MIN_FLEXIBLE = 6;

type DateOptimizerContext = { config: DateOptimizerConfig; source?: CalendarSource; diagnostics: DateOptimizerDiagnostics };

type RoutedRun = {
  adapterResults: ProviderSearchResult[];
  serpapi?: SerpApiSearchDiagnostics;
  /** Credit cap shared by the primary provider and the date optimiser. */
  budget?: TravelSearchRequest["creditBudget"];
  optimizer: DateOptimizerContext;
};

function newOptimizerDiagnostics(config: DateOptimizerConfig): DateOptimizerDiagnostics {
  return { enabled: config.enabled, trigger: config.enabled ? "not-needed" : "disabled", routes: [], creditsUsed: 0, cacheHits: 0, notes: [] };
}

/** Results that satisfy the requested length (and weekend wish) — what the fallback decision is based on. */
function fitsRequestedLength(trip: ItineraryOption, request: TravelSearchRequest): boolean {
  if (request.minNights && trip.nights < request.minNights) return false;
  if (request.maxNights && trip.nights > request.maxNights) return false;
  if (request.weekendOnly && !spansWeekend(trip.dates.depart, trip.dates.return)) return false;
  return true;
}

const MAX_SUPPLEMENTARY_CATALOGUE = 12;

/**
 * May the catalogue answer without a paid search? Supplementary cached prices
 * (Travelpayouts) are shown, but never decide that SerpApi can be skipped.
 */
export function catalogueIsEnough(offers: CatalogueOffer[], strategy: SerpApiSearchDiagnostics["strategy"]): boolean {
  const primaryOffers = offers.filter((o) => !isSupplementaryProvider(o.source.provider));
  return strategy === "specific" ? primaryOffers.some((o) => o.flight.completeness === "complete") : primaryOffers.length >= CATALOGUE_MIN_FLEXIBLE;
}

/**
 * Matching catalogue offers of supplementary sources (Travelpayouts), shown
 * next to the SerpApi answer of a flexible search at no cost. Cheapest first,
 * capped; never used for specific searches (Google Flights gives real flights).
 */
export function supplementaryCatalogueResult(offers: CatalogueOffer[], strategy: SerpApiSearchDiagnostics["strategy"]): ProviderSearchResult | undefined {
  if (strategy !== "flexible") return undefined;
  const supplementary = offers
    .filter((offer) => isSupplementaryProvider(offer.source.provider))
    .sort((a, b) => a.priceCzk - b.priceCzk)
    .slice(0, MAX_SUPPLEMENTARY_CATALOGUE);
  if (supplementary.length === 0) return undefined;
  return {
    provider: "tripwise-catalogue",
    status: "success",
    results: supplementary.map(itineraryFromOffer),
    warnings: ["Doplňkové orientační ceny z mezipaměti Aviasales (Travelpayouts) uložené v katalogu."],
    durationMs: 0,
  };
}

/**
 * Search routing:
 *   1. fresh catalogue offers that satisfy the request → no paid call
 *   2. SerpApi — Google Flights for a specific destination, Google Travel Explore otherwise
 *   3. existing providers only when SerpApi is unavailable, failed or returned too little
 * Free local helpers (airline search links) always run.
 */
async function runRoutedProviders(request: TravelSearchRequest, env: ServerEnv): Promise<RoutedRun> {
  const client = getSerpApiClient();
  const config = getSerpApiConfig();
  const local = localAdapters(env);
  const optimizerConfig = getDateOptimizerConfig();
  const optimizer: DateOptimizerContext = { config: optimizerConfig, diagnostics: newOptimizerDiagnostics(optimizerConfig) };

  if (!client.isConfigured() || process.env.SERPAPI_ENABLED === "false") {
    const adapterResults = await Promise.all([...fallbackAdapters(env), ...local].map((adapter) => runAdapter(adapter, request, env)));
    if (optimizerConfig.enabled) optimizer.diagnostics.notes.push("SerpApi není k dispozici — optimalizace termínů neběží.");
    return { adapterResults, optimizer };
  }
  optimizer.source = serpApiCalendarSource(client, config, { category: request.purpose === "discovery" ? "discovery" : "interactive", manual: !request.automated });

  const strategy: SerpApiSearchDiagnostics["strategy"] = request.destinationCodes?.length ? "specific" : "flexible";
  const diag: SerpApiSearchDiagnostics = { strategy, servedFromCatalogue: false, catalogueMatches: 0, creditsUsed: 0, cacheHits: 0, fallbackUsed: false, notes: [] };
  // One credit cap for the whole search: the provider call, return legs and the date optimiser —
  // also when the catalogue answers and only the optimiser may still pay.
  const budget = request.creditBudget ?? new CreditBudget(config.maxCreditsPerSearch);

  // 1) Reuse fresh catalogue offers.
  let supplementResult: ProviderSearchResult | undefined;
  if (!request.skipCatalogue && request.purpose !== "discovery") {
    const now = new Date();
    const offers = activeOffers(await getCatalogueRepository().read(), now).filter((offer) => offerMatchesRequest(offer, request, now));
    diag.catalogueMatches = offers.length;
    supplementResult = supplementaryCatalogueResult(offers, strategy);
    const enough = catalogueIsEnough(offers, strategy);
    if (enough) {
      diag.servedFromCatalogue = true;
      diag.notes.push(`Použili jsme ${offers.length} čerstvých nabídek z katalogu — bez placeného dotazu.`);
      const catalogueResult: ProviderSearchResult = {
        provider: "tripwise-catalogue",
        status: "success",
        results: offers.map(itineraryFromOffer),
        warnings: ["Výsledky z katalogu Tripwise (nedávno ověřené ceny)."],
        durationMs: 0,
      };
      const localResults = await Promise.all(local.map((adapter) => runAdapter(adapter, request, env)));
      return { adapterResults: [catalogueResult, ...localResults], serpapi: diag, budget, optimizer };
    }
  }

  // 2) SerpApi primary provider with the per-search credit cap.
  const routedRequest: TravelSearchRequest = { ...request, creditBudget: budget };
  const dateFinder = optimizerConfig.enabled && optimizer.source ? calendarRouteDateFinder({ config: optimizerConfig, source: optimizer.source, diagnostics: optimizer.diagnostics }) : undefined;
  const primary: TravelSourceAdapter = strategy === "specific" ? new SerpApiFlightsAdapter(client, config, undefined, dateFinder) : new SerpApiExploreAdapter(client, config);
  diag.provider = primary.name as SerpApiSearchDiagnostics["provider"];
  const [primaryResult, ...localResults] = await Promise.all([runAdapter(primary, routedRequest, env), ...local.map((adapter) => runAdapter(adapter, request, env))]);
  diag.creditsUsed = primaryResult.creditsUsed ?? 0;
  diag.cacheHits = primaryResult.cacheHits ?? 0;
  if (primaryResult.status === "skipped") diag.blockedReason = blockedReasonOf(primaryResult);

  // 3) Fallback chain — decided on results that fit the requested length, not
  //    on the raw count (30 two-night offers do not answer "a week by the sea").
  //    Stored supplementary offers ride along for free; they never change the decision.
  const adapterResults = [primaryResult, ...localResults, ...(supplementResult ? [supplementResult] : [])];
  diag.relevantCount = primaryResult.results.filter((trip) => fitsRequestedLength(trip, request)).length;
  if (primaryResult.status !== "success" || diag.relevantCount < MIN_PRIMARY_RESULTS) {
    diag.fallbackUsed = true;
    diag.notes.push(
      primaryResult.status !== "success"
        ? "SerpApi nebylo k dispozici — použili jsme záložní zdroje."
        : primaryResult.results.length >= MIN_PRIMARY_RESULTS
          ? "SerpApi vrátilo málo výsledků požadované délky — doplnili jsme další zdroje."
          : "SerpApi vrátilo málo výsledků — doplnili jsme další zdroje.",
    );
    adapterResults.push(...(await Promise.all(fallbackAdapters(env).map((adapter) => runAdapter(adapter, request, env)))));
    if (primaryResult.status !== "success" && primaryResult.results.length === 0 && request.purpose !== "discovery") {
      // Budget exhausted or API down: offer whatever the catalogue still has (even older offers).
      const now = new Date();
      // ± RELAXED_NIGHTS so "Řím na 3 noci" can still offer the 4-night trip as a labelled relaxed result.
      const relaxed = { ...request, skipCatalogue: true, ...relaxedLengthWindow(request) };
      const stored = activeOffers(await getCatalogueRepository().read(), now).filter((offer) => offerMatchesRequest({ ...offer, lastCheckedAt: now.toISOString() }, relaxed, now));
      if (stored.length > 0) {
        diag.notes.push(`Zobrazujeme i ${stored.length} uložených nabídek z katalogu.`);
        adapterResults.push({ provider: "tripwise-catalogue", status: "success", results: stored.map(itineraryFromOffer), warnings: ["Uložené nabídky z katalogu — ceny mohou být starší."], durationMs: 0 });
      }
    }
  }
  return { adapterResults, serpapi: diag, budget, optimizer };
}

/**
 * Flexible searches: Calendar date optimiser for promising destinations whose
 * found dates do not fit the duration policy. Additive; shares the search's
 * CreditBudget; any failure just means no extra dates.
 */
async function optimizeDates(request: TravelSearchRequest, routed: RoutedRun, candidates: ItineraryOption[]): Promise<ProviderSearchResult | undefined> {
  const { config, source, diagnostics } = routed.optimizer;
  if (!config.enabled || !source || request.destinationCodes?.length) return undefined;
  try {
    const now = new Date();
    const catalogue = activeOffers(await getCatalogueRepository().read(), now).map((o) => ({ origin: o.origin, destinationCode: o.destinationCode, departDate: o.departDate, nights: o.nights }));
    const plan = planDateOptimization({ request, candidates, catalogue, matchesNonDuration: (trip) => matchesExceptDuration(trip, request), config, now });
    diagnostics.trigger = plan.trigger;
    diagnostics.notes.push(...plan.notes);
    if (plan.jobs.length === 0) return undefined;
    const run = await runDateOptimizer(plan.jobs, { request, policy: plan.policy, existing: candidates, config, source, budget: routed.budget ?? request.creditBudget }, diagnostics);
    return {
      provider: "serpapi-calendar",
      status: "success",
      results: run.results,
      warnings: run.results.length > 0 ? ["Cenový kalendář Google Flights: orientační ceny pro termíny vhodné délky."] : [],
      creditsUsed: diagnostics.creditsUsed,
      cacheHits: diagnostics.cacheHits,
      requestCount: diagnostics.routes.filter((r) => r.outcome !== "skipped").length,
      durationMs: 0,
    };
  } catch (error) {
    diagnostics.notes.push(`Optimalizace termínů selhala: ${error instanceof Error ? error.message : "neznámá chyba"}`);
    return undefined;
  }
}

/**
 * Weekday / time constraints on the shown results: verified fits first, then
 * trips whose flight times are unknown, then soft misses ("po práci") — each
 * with a short note. Stable within each group (the score order stays).
 */
function withScheduleNotes(results: ItineraryOption[], request: TravelSearchRequest): ItineraryOption[] {
  const ranked = results.map((trip, index) => {
    const verdict = scheduleVerdictOf(trip, request);
    const notes = [...verdict.checks.filter((c) => !c.soft && c.status === "unknown"), ...verdict.softMisses].map((c) => c.note);
    return { trip: notes.length > 0 ? { ...trip, scheduleNotes: notes } : trip, rank: scheduleRank(verdict), index };
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map((r) => r.trip);
}

/** The warning that explains why the provider was skipped (budget, quota), not the first informational note. */
export function blockedReasonOf(result: Pick<ProviderSearchResult, "warnings" | "errorMessage">): string | undefined {
  const budget = result.warnings.find((w) => /limit|rozpočet|kvót|vyčerpan|rezerv/i.test(w));
  return budget ?? result.errorMessage ?? result.warnings.at(-1);
}

/** Credits, requests and cache hits of the whole search, read from its shared budget. */
function actionMeter(routed: RoutedRun): NonNullable<SerpApiSearchDiagnostics["action"]> {
  const budget = routed.budget as (CreditBudget & Partial<Pick<CreditBudget, "cacheHits" | "requests">>) | undefined;
  // Calendar lookups answered by a free cache peek never reach the client, so they are not on the budget.
  const peeked = routed.optimizer.diagnostics.routes.filter((r) => r.outcome === "cache").length;
  return { credits: budget?.used ?? 0, requests: budget?.requests ?? 0, cacheHits: (budget?.cacheHits ?? 0) + peeked };
}

function byScore(a: { score?: number }, b: { score?: number }) {
  return (b.score ?? 0) - (a.score ?? 0);
}

function byPrice(a: ItineraryOption, b: ItineraryOption) {
  const pa = a.priceCzk ?? a.totalPrice ?? Number.MAX_SAFE_INTEGER;
  const pb = b.priceCzk ?? b.totalPrice ?? Number.MAX_SAFE_INTEGER;
  return pa - pb;
}

function isInDateRange(trip: ItineraryOption, request: TravelSearchRequest) {
  if (request.targetMonth && trip.month !== request.targetMonth) return false;
  if (request.dateFrom && trip.dates.depart < request.dateFrom) return false;
  if (request.dateTo && trip.dates.depart > request.dateTo) return false;
  return true;
}

function matchesDestinationMode(trip: ItineraryOption, request: TravelSearchRequest) {
  if (request.destinationMode === "any") return true;
  // The user named the place ("Bali k moři") — the destination type cannot contradict it.
  if (request.destinationCodes?.includes(trip.destinationAirportCode)) return true;

  // Use the registry as the authoritative source — never trust the adapter-assigned trip.destinationMode
  const registeredModes = getDestinationModes(trip.destinationAirportCode);

  if (request.destinationMode === "warm") {
    // For unknown destinations, fall back to temperature check only
    if (registeredModes.length > 0 && !registeredModes.includes("warm") && !registeredModes.includes("sea")) {
      return false; // known non-warm/non-sea destination
    }
    return (trip.expectedTemperatureC ?? 0) >= (request.minTemperatureC ?? 18);
  }

  // For unknown destinations (not in registry): reject from sea/cityBreak exact matches
  if (registeredModes.length === 0) return false;

  return registeredModes.includes(request.destinationMode);
}

/**
 * Connections per direction: from the segments when both legs are known, else
 * what the provider states (Explore), else unknown. Unknown never fails the
 * max-connections constraint — price-only offers keep their place.
 */
function connectionsPerDirection(trip: ItineraryOption): number | undefined {
  if (trip.outboundSegments.length > 0 && trip.inboundSegments.length > 0) return Math.max(trip.outboundSegments.length, trip.inboundSegments.length) - 1;
  if (trip.stops !== undefined) return trip.stops;
  return trip.direct ? 0 : undefined;
}

function withinMaxStops(trip: ItineraryOption, request: TravelSearchRequest): boolean {
  if (request.maxStops === undefined || request.directOnly) return true;
  const connections = connectionsPerDirection(trip);
  return connections === undefined || connections <= request.maxStops;
}

function withinBudget(trip: ItineraryOption, request: TravelSearchRequest): boolean {
  if (request.maxBudget === undefined) return true;
  if ((request.budgetType ?? "flight") === "total") {
    if (trip.totalTripEstimateCzk === undefined) return true; // estimate missing → keep
    return trip.totalTripEstimateCzk <= request.maxBudget;
  }
  // flight budget
  if (trip.priceCzk === undefined) return false; // unknown currency → strict
  return trip.priceCzk <= request.maxBudget;
}

// Checks all hard constraints except destination mode — used to identify off-topic cheap results.
function matchesExceptDestinationMode(trip: ItineraryOption, request: TravelSearchRequest) {
  if (!request.origins.includes(trip.origin)) return false;
  if (!fitsSchedule(trip, request)) return false;
  if (!isInDateRange(trip, request)) return false;
  if (!withinBudget(trip, request)) return false;
  if (request.minNights && trip.nights < request.minNights) return false;
  if (request.maxNights && trip.nights > request.maxNights) return false;
  if (request.directOnly && !trip.direct) return false;
  if (!withinMaxStops(trip, request)) return false;
  if (request.weekendOnly && !spansWeekend(trip.dates.depart, trip.dates.return)) return false;
  return true;
}

// Every hard constraint except the trip length / weekend — used for the date
// optimiser and to keep length-mismatched real offers for the catalogue.
function matchesExceptDuration(trip: ItineraryOption, request: TravelSearchRequest) {
  if (!request.origins.includes(trip.origin)) return false;
  if (!matchesDestination(trip, request)) return false;
  if (!isInDateRange(trip, request)) return false;
  if (!withinBudget(trip, request)) return false;
  if (!matchesDestinationMode(trip, request)) return false;
  if (request.minTemperatureC && trip.expectedTemperatureC !== undefined && trip.expectedTemperatureC < request.minTemperatureC) return false;
  if (request.directOnly && !trip.direct) return false;
  if (!withinMaxStops(trip, request)) return false;
  return true;
}

function matchesDestination(trip: ItineraryOption, request: TravelSearchRequest) {
  if (request.destinationCodes?.length && !request.destinationCodes.includes(trip.destinationAirportCode)) return false;
  if (request.destinationAreaLabel && trip.country && trip.country !== request.destinationAreaLabel) return false;
  // World region scope ("Asie", "Karibik"): Explore areas are broader than the wish.
  if (!matchesExploreScope(request.exploreScope, { code: trip.destinationAirportCode, country: trip.country })) return false;
  return true;
}

/** Weekday / time / return-deadline constraints: only a strict violation fails; unknown times keep the trip (labelled). */
function fitsSchedule(trip: ItineraryOption, request: TravelSearchRequest): boolean {
  return !hasSchedule(request) || scheduleVerdictOf(trip, request).status !== "violated";
}

export function scheduleVerdictOf(trip: ItineraryOption, request: TravelSearchRequest) {
  return checkSchedule(tripTimesFrom({ departDate: trip.dates.depart, returnDate: trip.dates.return, outbound: trip.outboundSegments, inbound: trip.inboundSegments }), request);
}

function matchesHardConstraints(trip: ItineraryOption, request: TravelSearchRequest) {
  if (!request.origins.includes(trip.origin)) return false;
  if (!fitsSchedule(trip, request)) return false;
  if (!matchesDestination(trip, request)) return false;
  if (!isInDateRange(trip, request)) return false;
  if (!withinBudget(trip, request)) return false;
  if (request.minNights && trip.nights < request.minNights) return false;
  if (request.maxNights && trip.nights > request.maxNights) return false;
  if (!matchesDestinationMode(trip, request)) return false;
  if (request.minTemperatureC && (trip.expectedTemperatureC ?? 0) < request.minTemperatureC) return false;
  if (request.directOnly && !trip.direct) return false;
  if (!withinMaxStops(trip, request)) return false;
  if (request.weekendOnly && !spansWeekend(trip.dates.depart, trip.dates.return)) return false;
  return true;
}

function relaxationReasons(trip: ItineraryOption, request: TravelSearchRequest) {
  const reasons: string[] = [];
  if (!request.origins.includes(trip.origin)) reasons.push(`neodlétá z ${request.origins.join(" / ")}, ale z ${trip.origin}`);
  if (!isInDateRange(trip, request)) reasons.push("není v požadovaném termínu");
  if (!withinBudget(trip, request)) reasons.push("nemá potvrzenou cenu v rozpočtu");
  if (request.minNights && trip.nights < request.minNights) reasons.push("je kratší než požadovaná délka");
  if (request.maxNights && trip.nights > request.maxNights) reasons.push("je delší než požadovaná délka");
  if (!matchesDestinationMode(trip, request)) reasons.push("má jiný typ destinace");
  if (request.minTemperatureC && (trip.expectedTemperatureC ?? 0) < request.minTemperatureC) reasons.push("má nižší očekávanou teplotu");
  if (request.directOnly && !trip.direct) reasons.push("obsahuje přestup");
  if (!withinMaxStops(trip, request)) reasons.push("má víc přestupů, než chceš");
  return reasons;
}

function relaxedBudgetOk(trip: ItineraryOption, request: TravelSearchRequest): boolean {
  if (request.maxBudget === undefined) return true;
  const relaxedLimit = request.maxBudget * 1.25;
  if ((request.budgetType ?? "flight") === "total") {
    if (trip.totalTripEstimateCzk === undefined) return true;
    return trip.totalTripEstimateCzk <= relaxedLimit;
  }
  const price = trip.priceCzk ?? trip.totalPrice;
  if (price === undefined) return true;
  return price <= relaxedLimit;
}

function relaxedCandidate(trip: ItineraryOption, request: TravelSearchRequest) {
  if (!isInDateRange(trip, request)) return false;
  if (!matchesDestinationMode(trip, request)) return false;
  if (request.minTemperatureC && (trip.expectedTemperatureC ?? 0) < request.minTemperatureC - 3) return false;
  if (!relaxedBudgetOk(trip, request)) return false;
  const window = relaxedLengthWindow(request);
  if (window.minNights !== undefined && trip.nights < window.minNights) return false;
  if (window.maxNights !== undefined && trip.nights > window.maxNights) return false;
  return true;
}

/** Keeps the first (best-ranked) offer of each origin + destination + dates; later fare variants are dropped. */
function firstPerTrip() {
  const seen = new Set<string>();
  return (trip: ItineraryOption) => {
    const key = `${trip.origin}|${trip.destinationAirportCode}|${trip.dates.depart}|${trip.dates.return}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}

/** Nights a relaxed result may differ from the requested length. */
const RELAXED_NIGHTS = 1;

/** The stay length a relaxed result may have (never below one night). */
export function relaxedLengthWindow(request: Pick<TravelSearchRequest, "minNights" | "maxNights">): Pick<TravelSearchRequest, "minNights" | "maxNights"> {
  return {
    minNights: request.minNights ? Math.max(1, request.minNights - RELAXED_NIGHTS) : request.minNights,
    maxNights: request.maxNights ? request.maxNights + RELAXED_NIGHTS : request.maxNights,
  };
}

function buildRelaxationMessages(request: TravelSearchRequest, relaxedResults: ItineraryOption[]) {
  if (relaxedResults.length === 0) return [];

  const messages = ["Nemáme přesnou shodu pro zadané podmínky."];
  if (request.origins.includes("PED") && relaxedResults.some((trip) => trip.origin !== "PED")) {
    messages.push("Pardubice zatím nemají v dostupných datech dostatek spojení.");
    messages.push("Zkusili jsme Prahu a Vídeň jako alternativní odlety.");
  }
  if (request.directOnly && relaxedResults.some((trip) => !trip.direct)) messages.push("Povolili jsme přestup.");
  if (relaxedResults.some((trip) => !withinMaxStops(trip, request))) messages.push("Povolili jsme víc přestupů.");
  if (request.minTemperatureC !== undefined && relaxedResults.some((trip) => (trip.expectedTemperatureC ?? 0) < request.minTemperatureC!)) {
    messages.push("Rozšířili jsme teplotní limit.");
  }
  if (request.maxBudget !== undefined) {
    const overBudget = relaxedResults.some((trip) => !withinBudget(trip, request));
    if (overBudget) messages.push("Rozšířili jsme rozpočet pro nejbližší alternativy.");
  }
  return messages;
}

function featured(results: ItineraryOption[], request: TravelSearchRequest) {
  // Recommendation eligibility: the headline pick should be a stay of a sensible
  // length for the intent (a 1-night "beach holiday" is never the best value).
  const policy = policyOf(request);
  const recommended = results.find((trip) => isRecommendedStay({ nights: trip.nights, usableHours: usableDestinationHours(trip) }, policy));
  return {
    bestValue: recommended ?? results[0],
    cheapest: [...results].sort(byPrice)[0],
    mostComfortable: [...results].sort((a, b) => (b.scoreBreakdown?.comfort ?? 0) - (a.scoreBreakdown?.comfort ?? 0))[0],
    bestWeekend: [...results].sort((a, b) => b.weekendFit - a.weekendFit)[0],
  };
}

function availabilityNoteFor(trip: ItineraryOption, linkType: LinkType) {
  if (trip.availabilityNote) return trip.availabilityNote;
  if (trip.availabilityStatus === "verified") return "Ověřená dostupná nabídka z poskytovatele.";
  if (trip.availabilityStatus === "indicative") return "Orientační cena z cache. Dostupnost ověř u zdroje.";
  if (linkType === "search" || trip.availabilityStatus === "search") return "Otevře se vyhledávání u dopravce. Dostupnost konkrétního dne nemusí být garantovaná.";
  if (trip.availabilityStatus === "mock") return "Demo výsledek z MVP dat. Cenu a dostupnost ověř u dopravce.";
  return "Zdroj zatím neumí přesný odkaz.";
}

function normalizeProviderLink(trip: ItineraryOption): ItineraryOption {
  const providerLink = buildProviderLink(trip);
  const linkType = trip.linkType ?? providerLink.linkType;
  const deepLink = trip.deepLink ?? providerLink.url;

  return {
    ...trip,
    deepLink,
    sourceUrl: deepLink,
    linkType,
    linkNote: trip.linkNote ?? providerLink.linkNote,
    availabilityNote: availabilityNoteFor(trip, linkType),
  };
}

function dedupeItineraries(results: ItineraryOption[]) {
  const byKey = new Map<string, ItineraryOption>();

  for (const result of results) {
    const key = [result.origin, result.destinationAirportCode, result.dates.depart, result.dates.return, result.providerResultId ?? result.id].join("|");
    const existing = byKey.get(key);
    if (!existing || (result.availabilityStatus === "verified" && existing.availabilityStatus !== "verified")) {
      byKey.set(key, result);
    }
  }

  return [...byKey.values()];
}

function timeoutMsForAdapter(adapter: TravelSourceAdapter, env: ServerEnv) {
  if (adapter.name === "serpapi-explore" || adapter.name === "serpapi-flights") {
    // Explore responses take up to ~30 s; specific searches chain up to 3 requests.
    return getSerpApiConfig().timeoutMs * 2 + 5000;
  }
  // Calendar first, then exact searches in parallel: two sequential requests.
  if (adapter.name === "ignav") return getIgnavConfig().timeoutMs * 2 + 5000;
  return adapter.name === "ryanair-unofficial" ? env.ryanairUnofficialTimeoutMs : providerTimeoutMs;
}

async function runAdapter(adapter: TravelSourceAdapter, request: TravelSearchRequest, env: ServerEnv): Promise<ProviderSearchResult> {
  const startedAt = Date.now();
  try {
    if (!adapter.isConfigured()) {
      return {
        provider: adapter.name,
        status: "skipped",
        results: [],
        warnings: [unconfiguredProviderWarnings[adapter.name] ?? `${adapter.name} is not configured.`],
        durationMs: Date.now() - startedAt,
      };
    }

    const timeoutMs = timeoutMsForAdapter(adapter, env);
    const timeout = new Promise<ProviderSearchResult>((resolve) => {
      setTimeout(
        () =>
          resolve({
            provider: adapter.name,
            status: "timeout",
            results: [],
            warnings: [
              adapter.name === "ryanair-unofficial"
                ? `Ryanair nestihl odpovědět do ${Math.round(timeoutMs / 1000)} s. Zobrazujeme ostatní zdroje.`
                : `${adapter.name} timed out after ${timeoutMs} ms.`,
            ],
            errorMessage: "Provider timeout",
            durationMs: Date.now() - startedAt,
            timeoutCount: adapter.name === "ryanair-unofficial" ? 1 : undefined,
          }),
        timeoutMs,
      );
    });

    const result = await Promise.race([adapter.searchTrips(request), timeout]);
    return {
      ...result,
      durationMs: result.durationMs ?? Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ...errorProviderResult(adapter.name, error),
      durationMs: Date.now() - startedAt,
    };
  }
}

const CLEARED_LABELS: Record<ClearableConstraint, string> = {
  budget: "Rozpočet jsme na tvé přání nepoužili.",
  dates: "Termín jsme na tvé přání nechali otevřený (nejbližších 30 dní).",
  length: "Délku pobytu jsme na tvé přání neomezili (2–14 nocí).",
  destination: "Typ destinace jsme na tvé přání neomezili.",
  origins: "Letiště odletu jsme na tvé přání nastavili na výchozí Prahu a Vídeň.",
  weather: "Požadavek na počasí jsme na tvé přání vynechali.",
  direct: "Povolili jsme i lety s přestupem.",
  stops: "Počet přestupů jsme na tvé přání neomezili.",
  early: "Brzké ranní odlety jsme na tvé přání nepenalizovali.",
  travellers: "Hledáme pro jednoho cestujícího (ceny jsou vždy na osobu).",
  schedule: "Dny a časy odletu a návratu jsme na tvé přání neomezili.",
};

function clearConstraint(request: TravelSearchRequest, constraint: ClearableConstraint): TravelSearchRequest {
  switch (constraint) {
    case "budget":
      return { ...request, maxBudget: undefined, budgetType: undefined, budgetPartyTotal: undefined };
    case "dates":
      return { ...request, dateFrom: undefined, dateTo: undefined, targetMonth: undefined, datePrecision: undefined, dateLabel: undefined, latestReturn: undefined };
    case "schedule":
      return { ...request, departWeekdays: undefined, returnWeekdays: undefined, returnWeekdayLatest: undefined, departAfter: undefined, returnBy: undefined, noNightArrival: undefined, softConstraints: undefined };
    case "length":
      return { ...request, minNights: 2, maxNights: 14 };
    case "destination":
      return { ...request, destinationMode: "any", destinationCodes: undefined, destinationAreaId: undefined, destinationAreaLabel: undefined, exploreScope: undefined };
    case "origins":
      return { ...request, origins: ["PRG", "VIE"] };
    case "weather":
      return { ...request, minTemperatureC: undefined, weatherPreference: undefined };
    case "direct":
      return { ...request, directOnly: false };
    case "stops":
      return { ...request, maxStops: undefined };
    case "early":
      return { ...request, avoidEarlyFlights: false };
    case "travellers":
      // A party budget split per person goes back to the amount the user typed.
      return { ...request, adults: 1, maxBudget: request.budgetPartyTotal ?? request.maxBudget, budgetPartyTotal: undefined };
  }
}

/**
 * Parses the wish and applies UI-level adjustments (cleared constraints and
 * explicit overrides). Exported for reuse by the discovery scanner and tests.
 */
export function buildSearchRequest(input: SearchTripsInput): TravelSearchRequest {
  const { overrides, cleared, ...base } = input;
  let request = parseTravelWish(input.wish, base);
  for (const constraint of cleared ?? []) {
    request = clearConstraint(request, constraint);
    request = { ...request, assumptions: [...(request.assumptions ?? []), CLEARED_LABELS[constraint]] };
  }
  let explicitOverride = false;
  if (overrides) {
    // A removed chip beats advanced filters and preference defaults too.
    const definedOverrides = Object.fromEntries(Object.entries(withoutClearedFields(overrides, cleared ?? [])).filter(([, value]) => value !== undefined));
    request = { ...request, ...definedOverrides };
    explicitOverride = definedOverrides.minNights !== undefined && definedOverrides.maxNights !== undefined;
    // Explicit dates replace whatever date phrase the wish contained.
    if (definedOverrides.dateFrom || definedOverrides.dateTo) {
      request = { ...request, dateLabel: undefined, targetMonth: undefined, datePrecision: undefined };
    }
  }
  // Re-resolve the duration policy after UI adjustments: explicit nights
  // (wish or filters) win, a cleared length is broad, otherwise the intent
  // (which overrides may have changed, e.g. destination type) decides.
  const length = tripLengthFromWish(input.wish);
  if (explicitOverride || (request.durationSource === "explicit" && !cleared?.includes("length"))) {
    return boundByReturnDeadline(withDurationPolicy(request, { length, explicit: true }));
  }
  if (cleared?.includes("length")) return boundByReturnDeadline(withDurationPolicy(request, { cleared: true }));
  return boundByReturnDeadline(withDurationPolicy(request, { length }));
}

/**
 * "Nejpozději zpět" bounds the whole trip: providers and the catalogue are asked
 * only for departures that can still be home in time (latest return − shortest
 * stay); the arrival itself is checked on every result (overnight arrivals count).
 */
function boundByReturnDeadline(request: TravelSearchRequest): TravelSearchRequest {
  if (!request.latestReturn) return request;
  const minNights = request.minNights ?? request.durationPolicy?.acceptable[0];
  const lastDeparture = latestDepartureFor(request.latestReturn, minNights);
  const dateTo = request.dateTo && request.dateTo < lastDeparture ? request.dateTo : lastDeparture;
  return { ...request, dateTo };
}

/**
 * Google Travel Explore only knows three trip lengths (weekend / week / two
 * weeks). The bucket is a *provider query parameter* only: the request keeps
 * the user's nights and results are filtered by them afterwards. The user is
 * told when the provider cannot express the exact length.
 */
function noteProviderDuration(request: TravelSearchRequest): TravelSearchRequest {
  if (!getSerpApiClient().isConfigured() || process.env.SERPAPI_ENABLED === "false") return request;
  const bucket = exploreDurationForRequest(request);
  const [lo, hi] = [request.minNights ?? bucket.nights[0], request.maxNights ?? bucket.nights[1]];
  if (lo >= bucket.nights[0] && hi <= bucket.nights[1] && (lo !== bucket.nights[0] || hi !== bucket.nights[1])) {
    const unit = hi === 1 ? "noc" : hi <= 4 ? "noci" : "nocí";
    const wanted = lo === hi ? `${lo} ${unit}` : `${lo}–${hi} ${unit}`;
    return {
      ...request,
      assumptions: [...(request.assumptions ?? []), `Google hledá pobyty typu „${bucket.label}“ — výsledky filtrujeme na ${wanted}.`],
    };
  }
  return request;
}

export async function searchTrips(input: SearchTripsInput): Promise<SearchResponse> {
  const env = getServerEnv();
  const parsedRequest = noteProviderDuration(buildSearchRequest(input));
  const routed = await runRoutedProviders(parsedRequest, env);
  const optimized = await optimizeDates(
    parsedRequest,
    routed,
    routed.adapterResults.flatMap((result) => result.results).filter((t) => t.provider !== "airline-search-link").map(normalizeCurrency),
  );
  const adapterResults = optimized ? [...routed.adapterResults, optimized] : routed.adapterResults;
  if (routed.serpapi) routed.serpapi.action = actionMeter(routed);
  const providerWarnings = adapterResults.flatMap((result) => result.warnings.map((warning) => `${result.provider}: ${warning}`));
  const providerRunStatuses: ProviderRunStatus[] = adapterResults.map((result) => ({
    provider: result.provider,
    status: result.status,
    durationMs: result.durationMs ?? 0,
    resultCount: result.results.length,
    warningCount: result.warnings.length,
    errorMessage: result.errorMessage,
    requestCount: result.requestCount,
    timeoutCount: result.timeoutCount,
    creditsUsed: result.creditsUsed,
    cacheHits: result.cacheHits,
  }));
  const providerStatuses = getProviderStatuses();
  const statusByName = new Map(providerStatuses.map((provider) => [provider.name, provider] as const));
  const noActiveFlightProviders =
    !statusByName.get("skyscanner-live")?.enabled &&
    !statusByName.get("skyscanner-indicative")?.enabled &&
    !statusByName.get("duffel")?.enabled &&
    !statusByName.get("kiwi")?.enabled &&
    !statusByName.get("ryanair-unofficial")?.enabled &&
    !statusByName.get("travelpayouts")?.enabled &&
    !statusByName.get("serpapi-explore")?.enabled &&
    !statusByName.get("mock")?.enabled;

  // Separate search-only results before any scoring — they have no price and
  // must not enter the main recommendation pipeline.
  const allAdapterResults = adapterResults.flatMap((result) => result.results);
  const searchOnlyResults = allAdapterResults.filter((t) => t.provider === "airline-search-link");
  const pricedAdapterResults = allAdapterResults.filter((t) => t.provider !== "airline-search-link");

  // Currency normalization happens before scoring so price scoring uses CZK
  const rawResults = dedupeItineraries(pricedAdapterResults.map(normalizeProviderLink));
  const withCurrency = rawResults.map(normalizeCurrency);
  const enrichedResults = await Promise.all(withCurrency.map((trip) => enrichWeather(trip)));

  // Compute trip cost estimates for all results before scoring so that the
  // score function and any downstream UI can use totalTripEstimateCzk.
  const withTripCost = enrichedResults.map((trip) => {
    const estimate = estimateTripTotalCost(trip);
    return {
      ...trip,
      tripCostEstimate: estimate,
      totalTripEstimateCzk: estimate.totalEstimateCzk,
    };
  });

  // Global scoring is unchanged; the duration fit is attached separately and
  // only used for ordering relevant results and recommendation eligibility.
  const durationPolicy = policyOf(parsedRequest);
  const scoredResults = withTripCost
    .map((trip) => ({ ...scoreItinerary(trip, parsedRequest), durationSuitability: suitabilityOf(trip, durationPolicy) }))
    .sort(byScore);

  // Weather diagnostics — computed after scoring so we can inspect all enriched results.
  const weatherDiagnostics = {
    enrichedCount: scoredResults.filter((t) => t.weatherConfidence !== "unknown").length,
    forecastCount: scoredResults.filter((t) => t.weatherConfidence === "forecast").length,
    climateCount: scoredResults.filter((t) => t.weatherConfidence === "climate").length,
    unknownCount: scoredResults.filter((t) => t.weatherConfidence === "unknown").length,
    tempPenaltyCount: scoredResults.filter((t) => (t.expectedTemperatureC ?? Infinity) < (parsedRequest.minTemperatureC ?? Infinity)).length,
    rainPenaltyCount: scoredResults.filter(
      (t) => (t.expectedPrecipitationMmPerDay ?? 0) > 4 && parsedRequest.weatherPreference === "no-rain",
    ).length,
  };

  // Trip cost diagnostics — how many results have a resolved total estimate.
  const tripCostDiagnostics = {
    estimatedCount: scoredResults.filter((t) => t.totalTripEstimateCzk !== undefined).length,
  };

  // Destination diagnostics — computed on all scored results.
  const timeToHour = (t: string) => { const [h, m] = t.split(":").map(Number); return h + m / 60; };
  const earlyDepartureCount = scoredResults.filter((t) => timeToHour(t.departureTime) < 6).length;
  const destinationDiagnostics = {
    intent: parsedRequest.destinationMode,
    exactMatchCount: 0, // filled after primaryResults is resolved
    offTopicCount: 0,   // filled after offTopicResults is resolved
    unknownDestinationCount: scoredResults.filter((t) => getDestinationModes(t.destinationAirportCode).length === 0).length,
    mismatchCount: parsedRequest.destinationMode !== "any"
      ? scoredResults.filter((t) => {
          const modes = getDestinationModes(t.destinationAirportCode);
          return modes.length > 0 && !modes.includes(parsedRequest.destinationMode);
        }).length
      : 0,
  };

  // Separate sandbox results (Duffel test mode) from real candidates.
  // When showDuffelTestResults is false (default), sandbox results are excluded from
  // primary recommendations and placed in a separate section so they never mix with
  // real Ryanair / Kiwi candidates.
  const sandboxResults = scoredResults.filter((t) => t.isSandbox);
  const realResults = env.showDuffelTestResults ? scoredResults : scoredResults.filter((t) => !t.isSandbox);

  const exactResults = realResults.filter((trip) => trip.availabilityStatus === "verified" && matchesHardConstraints(trip, parsedRequest));
  const indicativeResults = realResults.filter((trip) => trip.availabilityStatus === "indicative" && matchesHardConstraints(trip, parsedRequest));
  const demoOrSearchResults = realResults.filter((trip) => !["verified", "indicative"].includes(trip.availabilityStatus) && matchesHardConstraints(trip, parsedRequest));
  const primaryCandidates = exactResults.length > 0 ? exactResults : indicativeResults.length > 0 ? indicativeResults : demoOrSearchResults;

  // Post-processing: dedup similar offers, remove dominated, limit result count
  let primaryResults: ItineraryOption[];
  let diagnostics: ReturnType<typeof postProcessResults>["diagnostics"] | undefined;
  try {
    const processed = postProcessResults(primaryCandidates, parsedRequest);
    primaryResults = processed.results;
    diagnostics = processed.diagnostics;
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[searchService] postProcessResults threw unexpectedly:", err);
    }
    // Fall back to unprocessed candidates so the search still returns results
    primaryResults = primaryCandidates.slice(0, 12);
    diagnostics = undefined;
  }

  if (hasSchedule(parsedRequest)) primaryResults = withScheduleNotes(primaryResults, parsedRequest);

  const relaxedResults =
    primaryResults.length > 0
      ? []
      : realResults
          .filter((trip) => relaxedCandidate(trip, parsedRequest))
          .map((trip) => ({
            ...trip,
            relaxationReasons: relaxationReasons(trip, parsedRequest),
          }))
          .filter((trip) => (trip.relaxationReasons?.length ?? 0) > 0)
          .sort(byScore)
          .filter(firstPerTrip())
          .slice(0, 5);

  // Off-topic results: match budget/dates/origin/length but NOT destination mode.
  // Only meaningful when user expressed a specific destination intent.
  const offTopicResults =
    parsedRequest.destinationMode !== "any"
      ? realResults
          .filter((trip) => !matchesHardConstraints(trip, parsedRequest) && matchesExceptDestinationMode(trip, parsedRequest))
          .sort(byPrice)
          .slice(0, 6)
      : [];

  // Real offers that only miss the requested length: never shown as matches,
  // but kept for the catalogue (short real offers are never thrown away).
  const shownIds = new Set([...primaryResults, ...indicativeResults, ...relaxedResults, ...offTopicResults].map((t) => t.id));
  const catalogueOnlyResults = realResults.filter((trip) => !shownIds.has(trip.id) && !matchesHardConstraints(trip, parsedRequest) && matchesExceptDuration(trip, parsedRequest));

  // Ryanair unofficial diagnostics
  const ryanairScored = scoredResults.filter((t) => t.provider === "ryanair-unofficial");
  const ryanairDiagnostics = {
    resultCount: ryanairScored.length,
    withVerificationUrl: ryanairScored.filter((t) => t.sourceUrl.includes("select?")).length,
    earlyDepartureCount: ryanairScored.filter((t) => {
      const [h] = t.departureTime.split(":").map(Number);
      return h < 6;
    }).length,
    offTopicCount: offTopicResults.filter((t) => t.provider === "ryanair-unofficial").length,
    requestCount: providerRunStatuses.find((p) => p.provider === "ryanair-unofficial")?.requestCount ?? 0,
    timeoutCount: providerRunStatuses.find((p) => p.provider === "ryanair-unofficial")?.timeoutCount ?? 0,
  };

  const searchDiagnostics = {
    pricedResultCount: pricedAdapterResults.filter((t) => t.priceCzk !== undefined || t.totalPrice !== undefined).length,
    searchOnlyCandidateCount: searchOnlyResults.length,
    finalDisplayedResultCount: primaryResults.length,
  };

  return {
    parsedRequest,
    appliedFilters: parsedRequest,
    exactResults: primaryResults,
    indicativeResults,
    relaxedResults,
    results: primaryResults,
    noActiveFlightProviders,
    providerStatuses,
    providerRunStatuses,
    providerWarnings,
    assumptions: parsedRequest.assumptions ?? [],
    unsupportedConstraints: parsedRequest.unsupportedConstraints ?? [],
    relaxationMessages: buildRelaxationMessages(parsedRequest, relaxedResults),
    featured: featured(primaryResults, parsedRequest),
    postProcessDiagnostics: diagnostics,
    sandboxResults,
    searchOnlyResults,
    offTopicResults,
    weatherDiagnostics,
    tripCostDiagnostics,
    destinationDiagnostics: {
      ...destinationDiagnostics,
      exactMatchCount: primaryResults.length,
      offTopicCount: offTopicResults.length,
    },
    earlyDepartureCount,
    ryanairDiagnostics,
    searchDiagnostics,
    serpapiDiagnostics: routed.serpapi,
    dateOptimizerDiagnostics: routed.optimizer.diagnostics,
    catalogueOnlyResults,
  };
}
