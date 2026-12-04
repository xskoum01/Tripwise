import type { SearchResponse, SearchTripsInput } from "@/lib/search/types";
import { activeOffers, mergeItineraries, pruneExpired } from "./catalogue";
import type { DiscoveryConfig } from "./config";
import { realItinerariesFromResponse } from "./eligibility";
import type { CatalogueRepository } from "./repository";
import { buildScanProfiles } from "./scanProfiles";
import { recordStepRuns, selectScanSteps, type StepHistory } from "./profileRotation";
import { buildDiscoverySteps, type DiscoveryProfile } from "./serpapiProfiles";
import { applyDeferrals, recordStepRun, type StepYieldHistory } from "./stepYield";
import type { CatalogueState, ScanProfile, ScanProfileResult, ScanSummary } from "./types";

export class ScanInProgressError extends Error {
  constructor() {
    super("Objevování už právě probíhá.");
  }
}

export class ScanTooSoonError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Katalog byl obnoven před chvílí. Další obnovení bude možné za ${Math.ceil(retryAfterSeconds / 60)} min.`);
  }
}

/** One search of a scan — legacy window profile or SerpApi discovery profile. */
export type ScanStep = { id: string; label: string; input: SearchTripsInput; longHaul?: boolean };

/** SerpApi discovery plan: profiles, the shared per-scan credit cap and the long-haul bound. */
export type SerpApiScanPlan = {
  profiles: DiscoveryProfile[];
  creditBudget: SearchTripsInput["creditBudget"];
  /** Max long-haul steps per scan (rotation); undefined = all requested ones (explicit profile refresh). */
  maxLongHaulSteps?: number;
  /** Full scans defer persistently empty steps (see stepYield.ts); an explicit profile refresh runs what was asked. */
  deferUnproductive?: boolean;
};

/**
 * Builds the scan plan. With SerpApi: discovery profiles (one Explore search
 * per profile × airport, sharing one credit cap); long-haul steps go last,
 * bounded and rotated by `history`. Without: the original origin-group ×
 * date-window plan for the Ryanair/Travelpayouts providers.
 */
export function buildScanSteps(config: DiscoveryConfig, now: Date, serpapi?: SerpApiScanPlan, history?: StepHistory): ScanStep[] {
  if (serpapi) {
    const steps = selectScanSteps(buildDiscoverySteps(serpapi.profiles, now), { history, maxLongHaulSteps: serpapi.maxLongHaulSteps });
    return steps.map((step) => ({
      id: step.id,
      label: step.label,
      longHaul: step.longHaul,
      input: { ...step.input, overrides: { ...step.input.overrides, creditBudget: serpapi.creditBudget } },
    }));
  }
  return buildScanProfiles(config, now).map((profile) => ({ id: profile.id, label: profile.label, input: scanProfileToSearchInput(profile, config) }));
}

export type ScannerDependencies = {
  repository: CatalogueRepository;
  /** The existing search engine (`searchTrips`) — injected for testability. */
  search: (input: SearchTripsInput) => Promise<SearchResponse>;
  /** Optional post-processing for new destinations (e.g. photo resolution). */
  onDestinations?: (codes: string[]) => Promise<void>;
  config: DiscoveryConfig;
  /** SerpApi discovery plan (profiles + shared credit cap + long-haul bound); omit for the legacy plan. */
  serpapi?: SerpApiScanPlan;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Converts a scan profile into an input for the existing search engine. */
export function scanProfileToSearchInput(profile: ScanProfile, config: DiscoveryConfig): SearchTripsInput {
  return {
    wish: "",
    cleared: ["budget"],
    overrides: {
      origins: profile.origins,
      dateFrom: profile.dateFrom,
      dateTo: profile.dateTo,
      minNights: profile.minNights,
      maxNights: profile.maxNights,
      destinationMode: "any",
      directOnly: false,
      weekendOnly: false,
      avoidEarlyFlights: false,
      intent: "value",
      maxDestinationsPerOrigin: config.destinationsPerOrigin,
      assumptions: [],
    },
  };
}

function serpapiNote(response: SearchResponse): string | undefined {
  const d = response.serpapiDiagnostics;
  if (!d) return undefined;
  const parts = [d.blockedReason, d.creditsUsed > 0 ? `${d.creditsUsed} kredit(y)` : undefined, d.cacheHits > 0 ? `${d.cacheHits}× z cache` : undefined].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function profileStatus(response: SearchResponse, realOffers: number): ScanProfileResult["status"] {
  const priced = response.providerRunStatuses.filter((run) => run.provider !== "airline-search-link" && run.provider !== "ryanair-deeplink");
  const active = priced.filter((run) => run.status !== "skipped");
  if (active.length === 0) return "skipped";
  const failing = active.filter((run) => run.status === "error" || run.status === "timeout");
  if (failing.length === active.length && realOffers === 0) return "failed";
  if (failing.length > 0) return "partial";
  return "ok";
}

let inProcessScan: Promise<ScanSummary> | undefined;

/**
 * Runs one discovery scan: every scan profile is searched sequentially with the
 * existing search engine, real priced offers are merged into the catalogue
 * (deduplicated), stale offers expire and very old ones are pruned.
 */
export function runDiscoveryScan(deps: ScannerDependencies): Promise<ScanSummary> {
  if (inProcessScan) return Promise.reject(new ScanInProgressError());
  inProcessScan = executeScan(deps).finally(() => {
    inProcessScan = undefined;
  });
  return inProcessScan;
}

export function isScanRunningInProcess(): boolean {
  return inProcessScan !== undefined;
}

async function executeScan({ repository, search, onDestinations, config, serpapi, now = () => new Date(), sleep = defaultSleep }: ScannerDependencies): Promise<ScanSummary> {
  const startedAt = now();

  // Acquire the persistent lock (protects against parallel processes, e.g. two dev servers).
  let history: StepHistory | undefined;
  let yieldHistory: StepYieldHistory | undefined;
  await repository.update((state) => {
    history = state.stepHistory;
    yieldHistory = state.stepYield;
    const lockAge = state.scanLock ? startedAt.getTime() - new Date(state.scanLock.startedAt).getTime() : Infinity;
    if (lockAge < config.staleLockMinutes * 60000) throw new ScanInProgressError();
    if (state.lastScan) {
      const sinceLast = startedAt.getTime() - new Date(state.lastScan.finishedAt).getTime();
      const cooldown = config.minScanIntervalMinutes * 60000;
      if (sinceLast < cooldown) throw new ScanTooSoonError((cooldown - sinceLast) / 1000);
    }
    return { ...state, scanLock: { startedAt: startedAt.toISOString() } };
  });

  const planned = buildScanSteps(config, startedAt, serpapi, history);
  const { run: profiles, deferred } = serpapi?.deferUnproductive ? applyDeferrals(planned, yieldHistory, startedAt) : { run: planned, deferred: [] };
  const results: ScanProfileResult[] = deferred.map(({ step, deferral }) => ({ profileId: step.id, label: step.label, status: "skipped", realOffers: 0, message: deferral.reason, providerStatuses: [] }));
  let added = 0;
  let updated = 0;
  let consecutiveFailures = 0;
  let aborted: string | undefined;
  const destinationCodes = new Set<string>();
  const activeBefore = activeOffers(await repository.read(), startedAt);
  const previouslyActive = new Set(activeBefore.map((offer) => offer.id));
  const knownDestinations = new Set(activeBefore.map((offer) => offer.destinationCode));

  try {
    for (const [index, profile] of profiles.entries()) {
      if (aborted) {
        results.push({ profileId: profile.id, label: profile.label, status: "skipped", realOffers: 0, message: aborted, providerStatuses: [] });
        continue;
      }
      if (index > 0) await sleep(config.delayBetweenProfilesMs);

      try {
        if (serpapi?.creditBudget && !serpapi.creditBudget.canSpend()) {
          results.push({ profileId: profile.id, label: profile.label, status: "skipped", realOffers: 0, message: "Limit kreditů na jedno objevování vyčerpán.", providerStatuses: [] });
          continue;
        }
        const creditsBefore = serpapi?.creditBudget?.used ?? 0;
        const response = await search(profile.input);
        const charged = (serpapi?.creditBudget?.used ?? 0) - creditsBefore;
        const real = realItinerariesFromResponse(response);
        const newDestinations = new Set(real.map((trip) => trip.destinationAirportCode).filter((code) => !knownDestinations.has(code)));
        real.forEach((trip) => {
          destinationCodes.add(trip.destinationAirportCode);
          knownDestinations.add(trip.destinationAirportCode);
        });
        const status = profileStatus(response, real.length);
        let stepAdded = 0;
        let stepUpdated = 0;

        await repository.update((state) => {
          const result = mergeItineraries(state, real, { now: now(), source: "scan", ttlHours: config.offerTtlHours });
          stepAdded = result.added;
          stepUpdated = result.updated;
          added += result.added;
          updated += result.updated;
          if (!serpapi) return result.state;
          // The rotation needs to know which SerpApi steps ran (skipped ones never reach this point);
          // the yield history what they returned for the credits they cost.
          const run = { at: now().toISOString(), charged, cacheHits: response.serpapiDiagnostics?.cacheHits ?? 0, offers: real.length, added: result.added, updated: result.updated, newDestinations: newDestinations.size, status };
          return { ...result.state, stepHistory: recordStepRuns(result.state.stepHistory, [profile.id], now()), stepYield: recordStepRun(result.state.stepYield, profile.id, run) };
        });

        results.push({
          profileId: profile.id,
          label: profile.label,
          status,
          realOffers: real.length,
          ...(serpapi ? { charged, added: stepAdded, updated: stepUpdated } : {}),
          providerStatuses: response.providerRunStatuses.map((run) => ({ provider: run.provider, status: run.status, resultCount: run.resultCount })),
          message: serpapiNote(response) ?? (status === "skipped" ? "Žádný cenový zdroj není zapnutý." : undefined),
        });

        consecutiveFailures = status === "failed" ? consecutiveFailures + 1 : 0;
        // Without SerpApi a skipped step means no priced provider at all → stop.
        // With SerpApi a skip is profile-specific (e.g. month out of range) → continue.
        if (status === "skipped" && !serpapi) aborted = "Není zapnutý žádný zdroj s cenami letenek.";
      } catch (error) {
        consecutiveFailures += 1;
        results.push({
          profileId: profile.id,
          label: profile.label,
          status: "failed",
          realOffers: 0,
          message: error instanceof Error ? error.message : "Neznámá chyba",
          providerStatuses: [],
        });
      }

      if (consecutiveFailures >= config.maxConsecutiveFailures) {
        aborted = "Zdroje opakovaně neodpovídají — objevování jsme přerušili, abychom je nezahlcovali.";
      }
    }

    if (onDestinations && destinationCodes.size > 0) {
      try {
        await onDestinations([...destinationCodes]);
      } catch {
        // Photo resolution is best-effort and must never fail the scan.
      }
    }
  } finally {
    const finishedAt = now();
    await repository.update((state): CatalogueState => {
      const pruned = pruneExpired(state, finishedAt, config.pruneAfterDays, previouslyActive);
      const okProfiles = results.filter((r) => r.status === "ok").length;
      const failedProfiles = results.filter((r) => r.status === "failed" || r.status === "skipped").length;
      const summary: ScanSummary = {
        id: `scan-${startedAt.getTime()}`,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        status: okProfiles === results.length && results.length > 0 ? "ok" : failedProfiles === results.length ? "failed" : "partial",
        profiles: results,
        added,
        updated,
        expired: pruned.expired,
        pruned: pruned.pruned,
        activeAfterScan: activeOffers(pruned.state, finishedAt).length,
        message: aborted,
      };
      return { ...pruned.state, lastScan: summary, scanLock: undefined };
    });
  }

  const final = await repository.read();
  if (!final.lastScan) throw new Error("Scan summary missing");
  return final.lastScan;
}
