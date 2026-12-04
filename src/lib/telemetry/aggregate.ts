import { TELEMETRY_MAX_EVENTS, type TelemetryDocument, type TelemetryEvent, type TelemetryKind } from "./types";

export const TELEMETRY_KINDS: TelemetryKind[] = ["search", "eurotrip", "discovery", "watch"];

export function emptyTelemetry(): TelemetryDocument {
  return { version: 1, events: [], totals: {} };
}

export function isTelemetryDocument(value: unknown): value is TelemetryDocument {
  const v = value as TelemetryDocument;
  return typeof v === "object" && v !== null && v.version === 1 && Array.isArray(v.events) && typeof v.totals === "object" && v.totals !== null;
}

function emptyKinds() {
  return Object.fromEntries(TELEMETRY_KINDS.map((k) => [k, { actions: 0, paidCredits: 0, cacheHits: 0, providerRequests: 0, zeroCredit: 0 }])) as TelemetryDocument["totals"][string];
}

/** Adds one event: newest first, bounded, monthly totals updated (pure). */
export function appendEvent(doc: TelemetryDocument, event: TelemetryEvent, maxEvents = TELEMETRY_MAX_EVENTS): TelemetryDocument {
  const month = event.at.slice(0, 7);
  const kinds = { ...emptyKinds(), ...(doc.totals[month] ?? {}) };
  const t = kinds[event.kind];
  kinds[event.kind] = {
    actions: t.actions + 1,
    paidCredits: t.paidCredits + event.paidCredits,
    cacheHits: t.cacheHits + event.cacheHits,
    providerRequests: t.providerRequests + event.providerRequests,
    zeroCredit: t.zeroCredit + (event.paidCredits === 0 ? 1 : 0),
  };
  return { version: 1, events: [event, ...doc.events].slice(0, maxEvents), totals: { ...doc.totals, [month]: kinds } };
}

export type KindSummary = {
  actions: number;
  paidCredits: number;
  avgPaidCredits: number;
  /** Share of actions that cost nothing. */
  zeroCreditRate: number;
  /** cacheHits / (cacheHits + providerRequests). */
  cacheHitRate: number;
  medianDurationMs: number;
};

export type TelemetrySummary = {
  events: number;
  since?: string;
  byKind: Record<TelemetryKind, KindSummary>;
  search: {
    /** Answered by the catalogue alone (no paid request). */
    catalogueOnlyRate: number;
    servedFrom: Record<string, number>;
    emptyRate: number;
    emptyReasons: Record<string, number>;
    avgPaidWhenProvider: number;
    forcedRefreshRate: number;
  };
};

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : 0);

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function summarizeKind(events: TelemetryEvent[]): KindSummary {
  const paid = events.reduce((s, e) => s + e.paidCredits, 0);
  const hits = events.reduce((s, e) => s + e.cacheHits, 0);
  const requests = events.reduce((s, e) => s + e.providerRequests, 0);
  return {
    actions: events.length,
    paidCredits: paid,
    avgPaidCredits: ratio(paid, events.length),
    zeroCreditRate: ratio(events.filter((e) => e.paidCredits === 0).length, events.length),
    cacheHitRate: ratio(hits, hits + requests),
    medianDurationMs: median(events.map((e) => e.durationMs)),
  };
}

/** Aggregates stored events (pure; the input is the bounded event list). */
export function summarizeTelemetry(events: TelemetryEvent[]): TelemetrySummary {
  const byKind = Object.fromEntries(TELEMETRY_KINDS.map((k) => [k, summarizeKind(events.filter((e) => e.kind === k))])) as Record<TelemetryKind, KindSummary>;
  const searches = events.filter((e): e is Extract<TelemetryEvent, { kind: "search" }> => e.kind === "search");
  const count = (values: string[]) => values.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});
  const provider = searches.filter((s) => s.servedFrom === "provider" || s.servedFrom === "fallback" || s.servedFrom === "catalogue+calendar");
  return {
    events: events.length,
    since: events.at(-1)?.at,
    byKind,
    search: {
      catalogueOnlyRate: ratio(searches.filter((s) => s.servedFrom === "catalogue").length, searches.length),
      servedFrom: count(searches.map((s) => s.servedFrom)),
      emptyRate: ratio(searches.filter((s) => s.relevantResults === 0).length, searches.length),
      emptyReasons: count(searches.flatMap((s) => (s.emptyReason ? [s.emptyReason] : []))),
      avgPaidWhenProvider: ratio(provider.reduce((s, e) => s + e.paidCredits, 0), provider.length),
      forcedRefreshRate: ratio(searches.filter((s) => s.forcedRefresh).length, searches.length),
    },
  };
}
