import { describe, expect, it } from "vitest";
import type { SearchResponse, TravelSearchRequest } from "@/lib/search/types";
import { appendEvent, emptyTelemetry, summarizeTelemetry } from "../aggregate";
import { constraintCategories, parseWatchReport, searchTelemetry, watchTelemetry } from "../events";
import { TelemetryRecorder } from "../recorder";
import type { SearchTelemetry, TelemetryDocument } from "../types";

const AT = "2026-12-04T12:00:00.000Z";
const ctx = { id: "e1", at: AT, durationMs: 120, forcedRefresh: false };

function request(over: Partial<TravelSearchRequest> = {}): TravelSearchRequest {
  return {
    wish: "Chci s přítelkyní Janou k moři do Řecka, max 9000 Kč", // must never reach telemetry
    origins: ["PRG", "VIE"],
    baggage: "cabin",
    avoidEarlyFlights: false,
    directOnly: false,
    weekendOnly: false,
    destinationMode: "sea",
    intent: "value",
    maxBudget: 9000,
    ...over,
  } as TravelSearchRequest;
}

type Diag = NonNullable<SearchResponse["serpapiDiagnostics"]>;

function response(diag: Partial<Diag> | undefined, results: number, over: Partial<SearchResponse> = {}): SearchResponse {
  const trips = Array.from({ length: results }, (_, i) => ({ destinationAirportCode: i % 2 ? "ATH" : "HER", completeness: i === 0 ? "complete" : "price-only" }));
  return {
    parsedRequest: request(),
    exactResults: trips,
    relaxedResults: [],
    offTopicResults: [],
    catalogueOnlyResults: [],
    providerRunStatuses: [],
    serpapiDiagnostics: diag ? ({ strategy: "flexible", servedFromCatalogue: false, catalogueMatches: 0, creditsUsed: 0, cacheHits: 0, fallbackUsed: false, notes: [], ...diag } as Diag) : undefined,
    ...over,
  } as unknown as SearchResponse;
}

describe("search telemetry", () => {
  it("stores constraint categories, never the wish text or values", () => {
    const event = searchTelemetry(response({ servedFromCatalogue: true, catalogueMatches: 8, action: { credits: 0, requests: 0, cacheHits: 0 } }, 6), ctx);
    const json = JSON.stringify(event);
    expect(json).not.toContain("Jan");
    expect(json).not.toContain("9000");
    expect(json).not.toContain("Řeck");
    expect(event.constraints).toEqual(["origins:2", "destination-type:sea", "budget:flight", "baggage:cabin"]);
  });

  it("classifies how the search was answered", () => {
    expect(searchTelemetry(response({ servedFromCatalogue: true, action: { credits: 0, requests: 0, cacheHits: 0 } }, 6), ctx).servedFrom).toBe("catalogue");
    expect(searchTelemetry(response({ servedFromCatalogue: true, action: { credits: 1, requests: 1, cacheHits: 0 } }, 6), ctx).servedFrom).toBe("catalogue+calendar");
    expect(searchTelemetry(response({ creditsUsed: 0, cacheHits: 2, action: { credits: 0, requests: 0, cacheHits: 2 } }, 5), ctx).servedFrom).toBe("cache");
    const paid = searchTelemetry(response({ creditsUsed: 2, action: { credits: 3, requests: 3, cacheHits: 1 } }, 5), ctx);
    expect(paid.servedFrom).toBe("provider");
    expect(paid.paidCredits).toBe(3); // the action meter (incl. optimiser), not only the adapter
    expect(paid.freshDataNeeded).toBe(true);
    expect(searchTelemetry(response({ blockedReason: "Denní limit", action: { credits: 0, requests: 0, cacheHits: 0 } }, 0), ctx)).toMatchObject({ servedFrom: "none", emptyReason: "budget-blocked" });
  });

  it("explains empty results", () => {
    const failed = response({ creditsUsed: 1, action: { credits: 1, requests: 1, cacheHits: 0 } }, 0, { providerRunStatuses: [{ provider: "serpapi-explore", status: "error", durationMs: 1, resultCount: 0, warningCount: 1 }] } as Partial<SearchResponse>);
    expect(searchTelemetry(failed, ctx)).toMatchObject({ emptyReason: "provider-failed", providerFailure: "serpapi-explore:error" });
    const strict = response({ creditsUsed: 1, action: { credits: 1, requests: 1, cacheHits: 0 } }, 0, { relaxedResults: [{}] } as unknown as Partial<SearchResponse>);
    expect(searchTelemetry(strict, ctx).emptyReason).toBe("constraints");
  });

  it("counts completeness and destinations of shown results", () => {
    const event = searchTelemetry(response({ servedFromCatalogue: true, action: { credits: 0, requests: 0, cacheHits: 0 } }, 4), ctx);
    expect(event.completeness).toEqual({ complete: 1, outboundOnly: 0, priceOnly: 3 });
    expect(event.destinations).toBe(2);
  });

  it("constraint categories cover dates, nights, stops and travellers", () => {
    expect(constraintCategories(request({ destinationCodes: ["FCO"], dateFrom: "2027-02-04", dateTo: "2027-02-08", datePrecision: "exact", minNights: 4, maxNights: 4, maxStops: 1, adults: 2, unsupportedConstraints: ["a", "b"], maxBudget: undefined, destinationMode: "any" })))
      .toEqual(["origins:2", "destination:specific", "dates:exact", "nights", "max-stops", "travellers", "baggage:cabin", "unsupported:2"]);
  });
});

describe("telemetry storage and summary", () => {
  const base = (over: Partial<SearchTelemetry>): SearchTelemetry => ({ ...searchTelemetry(response({ servedFromCatalogue: true, action: { credits: 0, requests: 0, cacheHits: 0 } }, 6), ctx), ...over });

  it("keeps a bounded event list but complete monthly totals", () => {
    let doc = emptyTelemetry();
    for (let i = 0; i < 5; i++) doc = appendEvent(doc, base({ id: `e${i}`, paidCredits: i % 2 }), 3);
    expect(doc.events).toHaveLength(3);
    expect(doc.events[0].id).toBe("e4");
    expect(doc.totals["2026-12"].search).toMatchObject({ actions: 5, paidCredits: 2, zeroCredit: 3 });
  });

  it("summarises catalogue-only rate, cache-hit rate and average paid credits", () => {
    const events = [
      base({ id: "a", servedFrom: "catalogue", paidCredits: 0, cacheHits: 0, providerRequests: 0 }),
      base({ id: "b", servedFrom: "provider", paidCredits: 3, cacheHits: 1, providerRequests: 3 }),
      base({ id: "c", servedFrom: "cache", paidCredits: 0, cacheHits: 2, providerRequests: 0 }),
      base({ id: "d", servedFrom: "provider", paidCredits: 1, cacheHits: 0, providerRequests: 1, relevantResults: 0, emptyReason: "no-offers" }),
    ];
    const s = summarizeTelemetry(events);
    expect(s.search.catalogueOnlyRate).toBe(0.25);
    expect(s.byKind.search.avgPaidCredits).toBe(1);
    expect(s.byKind.search.cacheHitRate).toBe(0.429); // 3 hits / (3 + 4 requests)
    expect(s.search.avgPaidWhenProvider).toBe(2);
    expect(s.search.emptyReasons).toEqual({ "no-offers": 1 });
  });

  it("recording failures never throw", async () => {
    const broken = { read: async () => emptyTelemetry(), write: async () => undefined, update: async () => Promise.reject(new Error("disk full")) } as unknown as import("@/lib/storage/jsonFileStore").DocumentStore<TelemetryDocument>;
    await expect(new TelemetryRecorder(broken).record(base({}))).resolves.toBeUndefined();
  });
});

describe("watch telemetry", () => {
  it("accepts only bounded numbers from the browser", () => {
    expect(parseWatchReport({ rules: 3, matchingOffers: 12, events: 1, durationMs: 4.6 })).toEqual({ rules: 3, matchingOffers: 12, events: 1, durationMs: 5 });
    expect(parseWatchReport({ rules: -1, matchingOffers: 0, events: 0, durationMs: 1 })).toBeUndefined();
    expect(parseWatchReport({ rules: "3", matchingOffers: 0, events: 0, durationMs: 1 })).toBeUndefined();
    expect(parseWatchReport({ rules: 1e9, matchingOffers: 0, events: 0, durationMs: 1 })).toBeUndefined();
    expect(parseWatchReport(null)).toBeUndefined();
  });

  it("the browser reporter posts only to Tripwise's own telemetry endpoint", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(`${process.cwd()}/src/lib/telemetry/watchClient.ts`, "utf8");
    expect(source.match(/fetch\(([^,]+)/g)).toEqual(['fetch("/api/telemetry"']);
    expect(/serpapi/i.test(source)).toBe(false);
  });

  it("a watch check never costs provider credits", () => {
    expect(watchTelemetry({ rules: 2, matchingOffers: 5, events: 0, durationMs: 3 }, { id: "w", at: AT })).toMatchObject({ paidCredits: 0, providerRequests: 0, kind: "watch" });
  });
});

describe("blocked reason", () => {
  it("names the budget warning, not the first informational note", async () => {
    const { blockedReasonOf } = await import("@/lib/search/searchService");
    expect(blockedReasonOf({ warnings: ["Google Travel Explore: délka pobytu „týden“, ceny jsou orientační.", "PRG: Rozpočet SerpApi je vyčerpaný. Denní limit dotazů na SerpApi (1) je vyčerpaný."] })).toContain("Denní limit");
    expect(blockedReasonOf({ warnings: ["poznámka"], errorMessage: "chyba" })).toBe("chyba");
  });
});
