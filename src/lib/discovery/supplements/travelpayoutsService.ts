import { getServerEnv } from "@/lib/config/env";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { estimateTripTotalCost } from "@/lib/search/tripCost";
import type { ItineraryOption } from "@/lib/search/types";
import { TravelpayoutsClient } from "@/lib/travelpayouts/client";
import { getTravelpayoutsConfig } from "@/lib/travelpayouts/config";
import { enrichWeather } from "@/lib/weather/openMeteoService";
import { getDiscoveryConfig } from "../config";
import { getScanAvailability } from "../queries";
import { getCatalogueRepository } from "../repository";
import { travelpayoutsAdmission } from "../sourcePolicy";
import { runSupplement } from "../supplement";
import { TravelpayoutsDiscoverySupplement } from "./travelpayoutsSupplement";
import type { SupplementRunSummary } from "./types";

/** Wiring of the Travelpayouts discovery supplement for the API route (server-only). */

export type TravelpayoutsSupplementStatus = {
  available: boolean;
  /** Why the run is not available (Czech, for the admin page). */
  reason?: string;
  months: number;
  perOrigin: number;
  cooldownMinutes: number;
  maxAgeHours: number;
  lastRun?: SupplementRunSummary;
};

export async function travelpayoutsSupplementStatus(): Promise<TravelpayoutsSupplementStatus> {
  const env = getServerEnv();
  const config = getTravelpayoutsConfig();
  const scan = getScanAvailability();
  const reason = !env.travelpayoutsToken
    ? "Chybí TRAVELPAYOUTS_API_TOKEN."
    : !config.discovery.enabled
      ? "Vypnuto — nastav TRAVELPAYOUTS_DISCOVERY_ENABLED=true."
      : !config.catalogueEnabled
        ? "Ukládání do katalogu je vypnuté — nastav TRAVELPAYOUTS_CATALOGUE_ENABLED=true."
        : !scan.allowed
          ? scan.reason
          : undefined;
  const state = await getCatalogueRepository().read();
  return {
    available: reason === undefined,
    reason,
    months: config.discovery.months,
    perOrigin: config.discovery.perOrigin,
    cooldownMinutes: config.discovery.cooldownMinutes,
    maxAgeHours: config.maxAgeHours,
    lastRun: state.supplementRuns?.travelpayouts,
  };
}

async function enrich(trip: ItineraryOption): Promise<ItineraryOption> {
  const withWeather = await enrichWeather(normalizeCurrency(trip));
  const estimate = estimateTripTotalCost(withWeather);
  return { ...withWeather, tripCostEstimate: estimate, totalTripEstimateCzk: estimate.totalEstimateCzk };
}

/** Runs the supplement; callers must check `travelpayoutsSupplementStatus().available` first. */
export function runTravelpayoutsSupplement(): Promise<SupplementRunSummary> {
  const env = getServerEnv();
  const config = getTravelpayoutsConfig();
  const discovery = getDiscoveryConfig();
  return runSupplement({
    repository: getCatalogueRepository(),
    supplement: new TravelpayoutsDiscoverySupplement(new TravelpayoutsClient(env.travelpayoutsToken ?? ""), config, { marker: env.travelpayoutsMarker }),
    enrich,
    admit: travelpayoutsAdmission(config),
    ttlHours: discovery.offerTtlHours,
    cooldownMinutes: config.discovery.cooldownMinutes,
    staleLockMinutes: discovery.staleLockMinutes,
  });
}
