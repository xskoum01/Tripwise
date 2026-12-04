import { getDiscoveryConfig } from "@/lib/discovery/config";
import { CreditBudget } from "@/lib/serpapi/budget";
import { getSerpApiClient } from "@/lib/serpapi/client";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { SerpApiError } from "@/lib/serpapi/errors";
import { flightsOneWay } from "@/lib/serpapi/oneWayService";
import { getEurotripConfig, isEurotripLiveSearchAvailable } from "./config";
import { addDays, todayIso } from "./dates";
import { matchRefreshedLeg, type LegRefreshStatus } from "./legRefresh";
import { getEurotripRepository } from "./repository";
import { runEurotripSearch } from "./search";
import { SerpApiEdgeProvider } from "./serpApiEdgeProvider";
import { mergeLegs, type StoredEurotrip } from "./store";
import type { EurotripItinerary, EurotripSearchRequest, EurotripSearchResult } from "./types";

/**
 * Server-side Eurotrip actions — each one an explicit user action:
 *   searchEurotrip — plan routes (≤ EUROTRIP_MAX_CREDITS_PER_SEARCH paid searches, hard max 10)
 *   refreshLeg     — "Aktualizovat cenu" of one leg (≤ 1 paid search)
 * Identical concurrent actions (double click, two tabs) share one run.
 */

export class EurotripUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EurotripUnavailableError";
  }
}

const REFRESH_MAX_CREDITS = 1;
const inFlight = new Map<string, Promise<unknown>>();

function once<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

function assertLiveAvailable() {
  if (!getEurotripConfig().enabled) throw new EurotripUnavailableError("Eurotrip je momentálně vypnutý.");
  if (!isEurotripLiveSearchAvailable()) throw new EurotripUnavailableError("Živé vyhledávání letů je teď vypnuté, proto Eurotrip nemůže hledat nové trasy.");
}

/** Credits this search may use: the configured cap, never more than the global reserve and daily limit allow. */
async function creditCap(): Promise<number> {
  const client = getSerpApiClient();
  const serp = getSerpApiConfig();
  const summary = await client.budgetSummary();
  const aboveReserve = summary.remaining - serp.reserveCredits;
  const leftToday = serp.dailyLimit - summary.usedToday;
  return Math.max(0, Math.min(getEurotripConfig().maxCreditsPerSearch, aboveReserve, leftToday));
}

export function searchEurotrip(request: EurotripSearchRequest): Promise<EurotripSearchResult> {
  assertLiveAvailable();
  return once(`search:${JSON.stringify(request)}`, async () => {
    const now = new Date();
    const config = getEurotripConfig();
    const cap = await creditCap();
    if (cap < 1) {
      return { status: "empty", message: "Rozpočet na vyhledávání letů je pro dnešek vyčerpaný. Zkus to prosím později.", cards: [], searchedAt: now.toISOString(), diagnostics: { creditsUsed: 0, creditCap: 0, providerCalls: 0, cacheHits: 0, stoppedReason: "budget", log: [] } };
    }
    const budget = new CreditBudget(cap);
    const minDate = addDays(todayIso(now), config.minDaysAhead);
    const provider = new SerpApiEdgeProvider(getSerpApiClient(), getSerpApiConfig(), budget, { now, minDate, maxLegMinutes: config.maxLegMinutes });
    const repository = getEurotripRepository();
    return runEurotripSearch(request, {
      provider,
      credits: budget,
      creditCap: cap,
      settings: { beamWidth: config.beamWidth, maxOrigins: config.maxOrigins, minHopKm: config.minHopKm, minDaysAhead: config.minDaysAhead, excludedRoutes: getDiscoveryConfig().excludedRoutes },
      now,
      save: async (itineraries) => (await repository.saveAll(itineraries, now, request.minNightsPerStop)).map((item) => item.itinerary),
    });
  });
}

export async function getStoredEurotrip(id: string): Promise<StoredEurotrip | undefined> {
  if (!/^[0-9a-f]{8}$/.test(id)) return undefined;
  return getEurotripRepository().get(id);
}

export type LegRefreshOutcome = {
  status: LegRefreshStatus;
  itinerary: EurotripItinerary;
  previousPriceCzk: number;
  currentPriceCzk: number;
  alternatives: number;
  creditsUsed: number;
};

export function refreshLeg(id: string, legIndex: number): Promise<LegRefreshOutcome> {
  assertLiveAvailable();
  return once(`leg:${id}:${legIndex}`, async () => {
    const now = new Date();
    const stored = await getStoredEurotrip(id);
    if (!stored) throw new SerpApiError("bad_request", "Tento Eurotrip už není uložený.");
    const leg = stored.itinerary.legs[legIndex];
    if (!leg) throw new SerpApiError("bad_request", "Neznámý let.");
    if (leg.date < addDays(todayIso(now), 1)) throw new SerpApiError("bad_request", "Tento let už nejde aktualizovat — odlétá příliš brzy.");

    const budget = new CreditBudget(REFRESH_MAX_CREDITS);
    const res = await flightsOneWay(getSerpApiClient(), getSerpApiConfig(), { from: leg.from, to: leg.to, date: leg.date, now }, { category: "interactive", manual: true, budget });
    const match = matchRefreshedLeg(leg, res.legs);
    let itinerary = stored.itinerary;
    if (match.chosen) {
      const legs = stored.itinerary.legs.map((l, i) => (i === legIndex ? match.chosen! : l));
      const updated = await getEurotripRepository().replaceLegs(id, mergeLegs(stored.itinerary.legs, legs), now, true);
      itinerary = updated?.itinerary ?? itinerary;
    }
    return {
      status: match.status,
      itinerary,
      previousPriceCzk: leg.priceCzk,
      currentPriceCzk: itinerary.legs[legIndex].priceCzk,
      alternatives: match.alternatives,
      creditsUsed: res.charged,
    };
  });
}
