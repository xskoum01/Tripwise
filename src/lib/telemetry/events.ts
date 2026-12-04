import type { EurotripSearchRequest, EurotripSearchResult } from "@/lib/eurotrip/types";
import type { ScanSummary } from "@/lib/discovery/types";
import type { SearchResponse, TravelSearchRequest } from "@/lib/search/types";
import type { DiscoveryTelemetry, EurotripTelemetry, SearchServedFrom, SearchTelemetry, WatchTelemetry } from "./types";

/**
 * Pure builders: user action result → telemetry event. They read only
 * structured fields (counts, codes, categories), never the wish text, so the
 * stored events carry no personal free text.
 */

export type EventContext = { id: string; at: string; durationMs: number };

/** Normalised constraint categories of a parsed request (no values, no text). */
export function constraintCategories(request: TravelSearchRequest): string[] {
  const out: string[] = [`origins:${Math.min(request.origins.length, 9)}`];
  if (request.destinationCodes?.length) out.push("destination:specific");
  else if (request.destinationAreaId || request.exploreScope) out.push("destination:area");
  if (request.destinationMode && request.destinationMode !== "any") out.push(`destination-type:${request.destinationMode}`);
  if (request.dateFrom || request.dateTo || request.targetMonth) out.push(`dates:${request.datePrecision ?? "window"}`);
  if (request.minNights !== undefined || request.maxNights !== undefined) out.push("nights");
  if (request.maxBudget !== undefined) out.push(`budget:${request.budgetType ?? "flight"}`);
  if (request.directOnly) out.push("direct-only");
  else if (request.maxStops !== undefined) out.push("max-stops");
  if (request.weekendOnly) out.push("weekend");
  if (request.avoidEarlyFlights) out.push("no-early-flights");
  if (request.minTemperatureC !== undefined || request.weatherPreference) out.push("weather");
  if ((request.adults ?? 1) > 1) out.push("travellers");
  if (request.baggage) out.push(`baggage:${request.baggage}`);
  const unsupported = request.unsupportedConstraints?.length ?? 0;
  if (unsupported > 0) out.push(`unsupported:${unsupported}`);
  return out;
}

function servedFrom(response: SearchResponse, paid: number, hits: number, results: number): SearchServedFrom {
  const diag = response.serpapiDiagnostics;
  if (!diag) return results > 0 ? "fallback" : "none";
  if (diag.servedFromCatalogue) return paid > 0 ? "catalogue+calendar" : "catalogue";
  if (diag.fallbackUsed && diag.creditsUsed === 0 && diag.cacheHits === 0) return results > 0 ? "fallback" : "none";
  if (paid === 0 && hits === 0) return diag.blockedReason ? "none" : results > 0 ? "fallback" : "none";
  if (paid === 0) return "cache";
  return diag.fallbackUsed ? "fallback" : "provider";
}

export function searchTelemetry(response: SearchResponse, ctx: EventContext & { forcedRefresh: boolean }): SearchTelemetry {
  const request = response.parsedRequest;
  const diag = response.serpapiDiagnostics;
  const action = diag?.action;
  const paid = action?.credits ?? diag?.creditsUsed ?? 0;
  const hits = action?.cacheHits ?? diag?.cacheHits ?? 0;
  const shown = response.exactResults;
  const from = servedFrom(response, paid, hits, shown.length);
  const failure = response.providerRunStatuses.find((p) => p.provider.startsWith("serpapi") && (p.status === "error" || p.status === "timeout"));
  const emptyReason: SearchTelemetry["emptyReason"] =
    shown.length > 0
      ? undefined
      : diag?.blockedReason
        ? "budget-blocked"
        : failure
          ? "provider-failed"
          : response.relaxedResults.length > 0 || response.offTopicResults.length > 0 || (response.catalogueOnlyResults?.length ?? 0) > 0
            ? "constraints"
            : "no-offers";
  return {
    id: ctx.id,
    at: ctx.at,
    kind: "search",
    durationMs: ctx.durationMs,
    paidCredits: paid,
    cacheHits: hits,
    providerRequests: action?.requests ?? paid,
    category: request.destinationCodes?.length ? "specific" : "flexible",
    constraints: constraintCategories(request),
    servedFrom: from,
    forcedRefresh: ctx.forcedRefresh,
    catalogueMatches: diag?.catalogueMatches ?? 0,
    relevantResults: shown.length,
    completeness: {
      complete: shown.filter((t) => t.completeness === "complete").length,
      outboundOnly: shown.filter((t) => t.completeness === "outbound-only").length,
      priceOnly: shown.filter((t) => t.completeness !== "complete" && t.completeness !== "outbound-only").length,
    },
    destinations: new Set(shown.map((t) => t.destinationAirportCode)).size,
    freshDataNeeded: from !== "catalogue" && from !== "catalogue+calendar",
    emptyReason,
    providerFailure: failure ? `${failure.provider}:${failure.status}` : undefined,
  };
}

export function eurotripTelemetry(request: EurotripSearchRequest, result: EurotripSearchResult, ctx: EventContext & { partialRoutes?: number }): EurotripTelemetry {
  const d = result.diagnostics;
  const coverage = result.coverage;
  return {
    id: ctx.id,
    at: ctx.at,
    kind: "eurotrip",
    durationMs: ctx.durationMs,
    paidCredits: d?.creditsUsed ?? 0,
    cacheHits: d?.cacheHits ?? 0,
    providerRequests: d?.providerCalls ?? 0,
    selectedAirports: request.origins.length,
    destinations: { ...request.destinations },
    nights: { ...request.nights },
    airports: { searched: coverage?.searched.length ?? 0, cached: coverage?.cached.length ?? 0, skipped: coverage?.skipped.length ?? 0 },
    completeRoutes: d?.completeRoutes ?? result.cards.length,
    partialRoutes: ctx.partialRoutes ?? d?.partialRoutes ?? 0,
    creditCap: d?.creditCap ?? 0,
    termination: d?.stoppedReason ?? (result.status === "partial" ? "partial" : "complete"),
  };
}

export type DiscoveryCounts = { newDestinations: number; duplicateObservations: number; cacheHits: number; providerRequests: number; countries: number; longHaulOffers: number };

export function discoveryTelemetry(summary: ScanSummary, counts: DiscoveryCounts, ctx: EventContext): DiscoveryTelemetry {
  return {
    id: ctx.id,
    at: ctx.at,
    kind: "discovery",
    durationMs: ctx.durationMs,
    paidCredits: summary.profiles.reduce((s, p) => s + (p.charged ?? 0), 0),
    cacheHits: counts.cacheHits,
    providerRequests: counts.providerRequests,
    steps: summary.profiles.length,
    skippedSteps: summary.profiles.filter((p) => p.status === "skipped").length,
    newOffers: summary.added,
    updatedOffers: summary.updated,
    newDestinations: counts.newDestinations,
    duplicateObservations: counts.duplicateObservations,
    countries: counts.countries,
    longHaulOffers: counts.longHaulOffers,
  };
}

/** Watch evaluation runs in the browser on the loaded catalogue; it reports numbers only. */
export type WatchReport = { rules: number; matchingOffers: number; events: number; durationMs: number };

const MAX_WATCH = 10_000;

/** Validates an untrusted watch report (browser → server); undefined when malformed. */
export function parseWatchReport(input: unknown): WatchReport | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const v = input as Record<string, unknown>;
  const fields = ["rules", "matchingOffers", "events", "durationMs"] as const;
  const out: Partial<WatchReport> = {};
  for (const f of fields) {
    const n = v[f];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > (f === "durationMs" ? 600_000 : MAX_WATCH)) return undefined;
    out[f] = Math.round(n);
  }
  return out as WatchReport;
}

export function watchTelemetry(report: WatchReport, ctx: Omit<EventContext, "durationMs">): WatchTelemetry {
  // Watch checks read the catalogue already loaded in the page: no provider request exists on this path.
  return { id: ctx.id, at: ctx.at, kind: "watch", durationMs: report.durationMs, paidCredits: 0, cacheHits: 0, providerRequests: 0, rules: report.rules, matchingOffers: report.matchingOffers, events: report.events };
}
