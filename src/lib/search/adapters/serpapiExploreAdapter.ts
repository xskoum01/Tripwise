import type { SerpApiClient } from "@/lib/serpapi/client";
import type { SerpApiConfig } from "@/lib/serpapi/config";
import { SerpApiError } from "@/lib/serpapi/errors";
import { exploreToItineraries, type ExploreResponse } from "@/lib/serpapi/normalize";
import { exploreAreaFor } from "@/lib/serpapi/exploreAreas";
import { BEACHES_INTEREST, exploreDurationForRequest, exploreMonthFor } from "@/lib/serpapi/searchParams";
import type { ItineraryOption, OriginAirport, ProviderSearchResult, TravelSearchRequest } from "../types";
import { skippedProviderResult, type TravelSourceAdapter } from "./baseAdapter";

/**
 * serpapi-explore — Google Travel Explore via SerpApi for flexible requests
 * ("kamkoli k moři v lednu"). One paid search per departure airport (Explore
 * can take several airports at once but then does not say which airport a
 * price belongs to). Results are price-only: destination, dates, price,
 * airline and stops — no times or flight numbers.
 */
export class SerpApiExploreAdapter implements TravelSourceAdapter {
  readonly name = "serpapi-explore" as const;
  readonly mode = "indicative" as const;

  constructor(
    private readonly client: SerpApiClient,
    private readonly config: SerpApiConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async searchTrips(request: TravelSearchRequest): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) return skippedProviderResult(this.name, "SerpApi není nakonfigurované (SERPAPI_API_KEY).");

    const month = exploreMonthFor(request, this.now());
    if (month.month === "") return skippedProviderResult(this.name, month.note ?? "Termín je mimo rozsah Google Travel Explore.");

    const duration = exploreDurationForRequest(request);
    const origins = request.origins.slice(0, this.config.exploreMaxOrigins) as OriginAirport[];
    const warnings: string[] = [];
    if (request.origins.length > origins.length) warnings.push(`Explore prohledává nejvýš ${origins.length} letiště najednou: ${origins.join(", ")}.`);
    if (month.note) warnings.push(month.note);

    // Country (wish) → its own area; otherwise Europe, anywhere or a world region (Asie, Karibik …).
    const area = request.destinationAreaId ?? exploreAreaFor(request.exploreScope);
    const beaches = request.exploreInterest === "beaches" || request.destinationMode === "sea";
    const results: ItineraryOption[] = [];
    let credits = 0;
    let cacheHits = 0;
    let lastError: SerpApiError | undefined;

    // Origins are queried in parallel (Explore responses take 5–30 s each).
    const outcomes = await Promise.all(
      origins.map(async (origin) => {
        if (request.creditBudget && !request.creditBudget.canSpend()) {
          return { origin, skipped: true as const };
        }
        try {
          const res = await this.client.search<ExploreResponse>(
            {
              engine: "google_travel_explore",
              departure_id: origin,
              ...(area ? { arrival_area_id: area } : {}),
              ...(beaches ? { interest: BEACHES_INTEREST } : {}),
              month: month.month,
              travel_duration: duration.value,
              ...(request.directOnly ? { stops: "1" } : {}),
              ...(request.maxBudget && (request.budgetType ?? "flight") === "flight" ? { max_price: String(request.maxBudget) } : {}),
            },
            { category: request.purpose === "discovery" ? "discovery" : "interactive", manual: !request.automated, budget: request.creditBudget, cacheTtlMinutes: this.config.cacheTtlMinutes.explore },
          );
          return { origin, res };
        } catch (error) {
          return { origin, error: error instanceof SerpApiError ? error : new SerpApiError("network") };
        }
      }),
    );

    for (const outcome of outcomes) {
      if ("skipped" in outcome) {
        warnings.push(`Limit kreditů pro tento dotaz vyčerpán — ${outcome.origin} jsme vynechali.`);
      } else if ("error" in outcome && outcome.error) {
        lastError = outcome.error;
        warnings.push(`${outcome.origin}: ${outcome.error.userMessage}${outcome.error.detail ? ` ${outcome.error.detail}` : ""}`);
      } else if ("res" in outcome && outcome.res) {
        credits += outcome.res.charged;
        cacheHits += outcome.res.fromCache ? 1 : 0;
        results.push(
          ...exploreToItineraries(outcome.res.data, outcome.origin, {
            currency: this.config.currency,
            maxResults: this.config.exploreMaxResults,
            sanity: { now: this.now(), minLeadDays: this.config.exploreMinLeadDays, maxPriceCzk: this.config.exploreMaxPrice },
          }),
        );
      }
    }

    const status: ProviderSearchResult["status"] =
      results.length > 0 ? "success" : lastError?.code === "timeout" ? "timeout" : lastError?.code === "budget_blocked" ? "skipped" : lastError ? "error" : "success";
    return {
      provider: this.name,
      status,
      results,
      warnings: [`Google Travel Explore: délka pobytu „${duration.label}“, ceny jsou orientační.`, ...warnings],
      errorMessage: results.length === 0 ? lastError?.userMessage : undefined,
      requestCount: origins.length,
      creditsUsed: credits,
      cacheHits,
    };
  }
}
