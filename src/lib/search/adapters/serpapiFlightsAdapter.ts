import type { SerpApiClient } from "@/lib/serpapi/client";
import type { SerpApiConfig } from "@/lib/serpapi/config";
import { SerpApiError } from "@/lib/serpapi/errors";
import { searchRoundTrip } from "@/lib/serpapi/flightsService";
import type { ExploreResponse } from "@/lib/serpapi/normalize";
import { exactDatesOf, exploreDurationForRequest, exploreMonthFor, serpStopsParam } from "@/lib/serpapi/searchParams";
import type { RouteDateFinder } from "@/lib/dateOptimizer/routeDates";
import type { ItineraryOption, ProviderSearchResult, TravelSearchRequest } from "../types";
import { skippedProviderResult, type TravelSourceAdapter } from "./baseAdapter";

/**
 * serpapi-flights — Google Flights via SerpApi for a specific destination.
 *  - multiple departure and arrival airports in one request
 *  - exact dates (advanced filters) → Google Flights directly
 *  - flexible dates → optional Calendar date finder (exact length, feature
 *    flag) or one Explore lookup for the cheapest dates of the month, then
 *    Google Flights for those dates
 *  - the return leg is resolved via departure_token for the best option(s);
 *    unresolved options stay "outbound-only" and are labelled as such
 */
export class SerpApiFlightsAdapter implements TravelSourceAdapter {
  readonly name = "serpapi-flights" as const;
  readonly mode = "indicative" as const;

  constructor(
    private readonly client: SerpApiClient,
    private readonly config: SerpApiConfig,
    private readonly now: () => Date = () => new Date(),
    /** Optional date finder (Calendar optimiser); undefined → Explore lookup only. */
    private readonly dateFinder?: RouteDateFinder,
  ) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async searchTrips(request: TravelSearchRequest): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) return skippedProviderResult(this.name, "SerpApi není nakonfigurované (SERPAPI_API_KEY).");
    const destinations = (request.destinationCodes ?? []).slice(0, 3);
    if (destinations.length === 0) return skippedProviderResult(this.name, "Google Flights potřebuje konkrétní destinaci.");

    const origins = request.origins.slice(0, 3);
    const category = request.purpose === "discovery" ? "discovery" : "interactive";
    const common = { category, manual: !request.automated, budget: request.creditBudget } as const;
    const warnings: string[] = [];
    let credits = 0;
    let cacheHits = 0;

    let calendarOffers: ItineraryOption[] = [];
    try {
      let dates = exactDatesOf(request);
      if (!dates && this.dateFinder) {
        const found = await this.dateFinder(request, origins[0], destinations[0]);
        if (found) {
          credits += found.credits;
          cacheHits += found.cacheHits;
          calendarOffers = found.offers;
          if (found.note) warnings.push(found.note);
          if (found.dates) dates = found.dates;
        }
      }
      if (!dates) {
        const month = exploreMonthFor(request, this.now());
        if (month.month === "") {
          if (calendarOffers.length > 0) return { provider: this.name, status: "success", results: calendarOffers, warnings, creditsUsed: credits, cacheHits };
          return skippedProviderResult(this.name, month.note ?? "Termín je mimo rozsah vyhledávání.");
        }
        const duration = exploreDurationForRequest(request);
        const explore = await this.client.search<ExploreResponse>(
          {
            engine: "google_travel_explore",
            departure_id: origins.join(","),
            arrival_id: destinations[0],
            month: month.month,
            travel_duration: duration.value,
            ...serpStopsParam(request),
          },
          { ...common, cacheTtlMinutes: this.config.cacheTtlMinutes.explore },
        );
        credits += explore.charged;
        cacheHits += explore.fromCache ? 1 : 0;
        if (!explore.data.start_date || !explore.data.end_date) {
          return { provider: this.name, status: "success", results: calendarOffers, warnings: ["Google nenašel pro tuto destinaci v daném období žádné lety.", ...warnings], creditsUsed: credits, cacheHits, requestCount: 1 };
        }
        dates = { outbound: explore.data.start_date, inbound: explore.data.end_date };
        warnings.push(`Nejlevnější termín podle Google: ${dates.outbound} – ${dates.inbound} (délka „${duration.label}“).`);
      }

      const trip = await searchRoundTrip(
        this.client,
        this.config,
        {
          origins,
          destinations,
          outboundDate: dates.outbound,
          returnDate: dates.inbound,
          adults: request.adults ?? 1,
          directOnly: request.directOnly,
          maxStops: request.maxStops,
          maxPricePerPerson: request.maxBudget && (request.budgetType ?? "flight") === "flight" ? request.maxBudget : undefined,
        },
        { ...common, resolveReturns: this.config.flightsResolveReturns },
      );
      credits += trip.credits;
      cacheHits += trip.cacheHits;
      const outboundOnly = trip.itineraries.filter((t) => t.completeness === "outbound-only").length;
      if (outboundOnly > 0) warnings.push(`U ${outboundOnly} možností známe jen let tam — zpáteční let upřesníš v detailu výletu.`);
      return { provider: this.name, status: "success", results: [...trip.itineraries, ...calendarOffers], warnings, creditsUsed: credits, cacheHits, requestCount: credits + cacheHits };
    } catch (error) {
      const e = error instanceof SerpApiError ? error : new SerpApiError("network");
      // Calendar dates found before the failure are still real (price-only) offers.
      if (calendarOffers.length > 0) {
        return { provider: this.name, status: "success", results: calendarOffers, warnings: [e.userMessage + (e.detail ? ` ${e.detail}` : ""), ...warnings], creditsUsed: credits, cacheHits };
      }
      return {
        provider: this.name,
        status: e.code === "timeout" ? "timeout" : e.code === "budget_blocked" ? "skipped" : "error",
        results: [],
        warnings: [e.userMessage + (e.detail ? ` ${e.detail}` : ""), ...warnings],
        errorMessage: e.userMessage,
        creditsUsed: credits,
        cacheHits,
      };
    }
  }
}
