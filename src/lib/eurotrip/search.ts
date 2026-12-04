import { coordinateLookup } from "./geo";
import { buildItinerary } from "./itinerary";
import { planEurotrip, type CreditMeter, type EdgeProvider, type PlannerSettings } from "./routePlanner";
import { selectCards } from "./routeScoring";
import type { EurotripCard, EurotripItinerary, EurotripSearchRequest, EurotripSearchResult } from "./types";

/**
 * One Eurotrip search: plan → itineraries → roles → persist. I/O comes in
 * through the dependencies (edge provider, credit meter, save), so the whole
 * flow runs in tests with recorded responses and never touches SerpApi.
 */

export type SearchDependencies = {
  provider: EdgeProvider;
  credits: CreditMeter;
  creditCap: number;
  settings: PlannerSettings;
  now: Date;
  /** Persists the shown itineraries; returns the stored versions (same ids). */
  save?: (itineraries: EurotripItinerary[]) => Promise<EurotripItinerary[]>;
};

const MESSAGES = {
  empty: "Pro zadané podmínky jsme nenašli proveditelnou trasu. Zkus jiný termín, delší cestu, vyšší cenu letenek nebo méně destinací.",
  emptyStopped: "Hledání skončilo dřív, než se podařilo najít celou trasu i se zpátečním letem.",
  partial: "Ukazujeme trasy, které jsme stihli poskládat. Jedno hledání prověří jen část možných kombinací, další varianty mohou existovat.",
} as const;

export async function runEurotripSearch(request: EurotripSearchRequest, deps: SearchDependencies): Promise<EurotripSearchResult> {
  const outcome = await planEurotrip(request, deps.settings, deps.provider, deps.credits, deps.now);
  const lookup = coordinateLookup(outcome.coordinates);
  const itineraries = outcome.journeys.map((legs) => buildItinerary(legs, lookup));
  let cards: EurotripCard[] = selectCards(itineraries, { preferDirect: request.preferDirect, style: request.style });

  if (deps.save && cards.length > 0) {
    const stored = await deps.save(cards.map((card) => card.itinerary));
    const byId = new Map(stored.map((it) => [it.id, it] as const));
    cards = cards.map((card) => ({ ...card, itinerary: byId.get(card.itinerary.id) ?? card.itinerary }));
  }

  const limited = outcome.limited || outcome.degraded;
  const status = cards.length === 0 ? "empty" : limited ? "partial" : "ok";
  const reason = outcome.stopped && outcome.stopped.code !== "credit_cap" ? ` ${outcome.stopped.message}` : "";
  const message =
    status === "ok" ? undefined : status === "partial" ? `${MESSAGES.partial}${reason}` : outcome.stopped ? `${MESSAGES.emptyStopped}${reason}` : MESSAGES.empty;

  return {
    status,
    message,
    cards,
    searchedAt: deps.now.toISOString(),
    coverage: outcome.coverage,
    diagnostics: {
      creditsUsed: deps.credits.used,
      creditCap: deps.creditCap,
      providerCalls: outcome.providerCalls,
      cacheHits: outcome.cacheHits,
      stoppedReason: outcome.stopped?.code,
      log: outcome.log,
      completeRoutes: outcome.journeys.length,
      partialRoutes: outcome.partialRoutes,
    },
  };
}
