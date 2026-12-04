import { readFileSync } from "node:fs";
import path from "node:path";
import type { CatalogueState } from "@/lib/discovery/types";

/**
 * Replay of recorded SerpApi responses for offline search tests (no network,
 * no credits). Identical responses for every code version, so before/after
 * measurements are comparable. Used from vi.mock factories.
 */

const RECORDED = path.resolve(__dirname, "fixtures/recorded");
const SERPAPI_FIXTURES = path.resolve(__dirname, "../../serpapi/__tests__/fixtures");

export const REPLAY_NOW = new Date("2026-12-04T09:00:00Z");

export function loadRecorded(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(RECORDED, name), "utf8")) as Record<string, unknown>;
}

function tryRecorded(name: string): Record<string, unknown> | undefined {
  try {
    return loadRecorded(name);
  } catch {
    return undefined;
  }
}

const loadSerp = (name: string) => JSON.parse(readFileSync(path.join(SERPAPI_FIXTURES, name), "utf8")) as Record<string, unknown>;

/** Replay table keyed by engine + the parameters that decide the response. */
export function replayResponse(params: URLSearchParams): Record<string, unknown> {
  const engine = params.get("engine");
  const dep = params.get("departure_id") ?? "";
  const arr = params.get("arrival_id") ?? "";
  if (engine === "google_travel_explore") {
    // World regions (probes 2026-12-04): Asia from Prague, North America from Vienna.
    const area = params.get("arrival_area_id");
    if (area === "/m/0j0k") return dep === "PRG" ? loadRecorded("explore-asia-prg-2w.json") : { destinations: [] };
    if (area === "/m/059g4") return dep === "VIE" ? loadRecorded("explore-namerica-vie-2w.json") : { destinations: [] };
    if (arr) return arr.includes("FCO") || arr.includes("CIA") ? loadRecorded("explore-route-prg-fco.json") : {};
    const duration = params.get("travel_duration");
    if (duration === "1") return dep === "PRG" ? loadRecorded("explore-weekend-prg.json") : dep === "VIE" ? loadRecorded("explore-weekend-vie.json") : { destinations: [] };
    if (duration === "2") return dep === "PRG" ? loadRecorded("explore-beach-week-prg-jan.json") : { destinations: [] };
    return { destinations: [] };
  }
  if (engine === "google_flights") {
    if (params.get("departure_token")) return loadSerp("flights-prg-fco-returns.json");
    return arr.includes("FCO") || arr.includes("CIA") ? loadSerp("flights-prg-fco.json") : {};
  }
  if (engine === "google_flights_calendar") {
    return tryRecorded(`calendar-${dep}-${arr}-${params.get("round_trip_days")}.json`) ?? { prices: [] };
  }
  return {};
}

/** Paid-search calls (engine names) made through the replay fetch since the last reset. */
export const replayState = { calls: [] as string[] };

export const replayFetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.pathname.endsWith("/account.json")) return new Response(JSON.stringify({ total_searches_left: 200 }), { status: 200 });
  replayState.calls.push(url.searchParams.get("engine") ?? "?");
  return new Response(JSON.stringify(replayResponse(url.searchParams)), { status: 200, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

/** In-memory document store (ledger / catalogue). */
export function memoryStore<T>(initial: T) {
  let value = initial;
  return {
    read: async () => value,
    write: async (next: T) => {
      value = next;
    },
    update: async (mutator: (current: T) => T | Promise<T>) => {
      value = await mutator(value);
      return value;
    },
  };
}

export function catalogueSnapshot(): CatalogueState {
  return loadRecorded("catalogue-snapshot.json") as unknown as CatalogueState;
}
