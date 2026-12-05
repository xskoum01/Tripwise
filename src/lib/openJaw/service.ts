import { getCatalogueRepository } from "@/lib/discovery/repository";
import type { EurotripLeg } from "@/lib/eurotrip/types";
import { CreditBudget } from "@/lib/serpapi/budget";
import { getSerpApiClient } from "@/lib/serpapi/client";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { SerpApiError } from "@/lib/serpapi/errors";
import { flightsOneWay } from "@/lib/serpapi/oneWayService";
import { groundTransportTable, nearbyReturnAirports } from "./groundTransport";

/**
 * "Porovnat návrat na jiné letiště" (server only) — an explicit user action on
 * the trip detail. Two Google Flights one-way searches, never more:
 *   1. origin → destination on the departure date
 *   2. destination → origin + ONE chosen return airport on the return date
 *      (one request with two arrival airports; each flight keeps the airport
 *      it really lands at). Live 2026-12-05: BCN → PRG,VIE returned flights to
 *      both airports; STN → PRG,PED,BRQ,OSR,VIE (five) came back empty.
 * The catalogue offer is only read: no new catalogue entry, no change of its
 * id, URL, price history, favourites or watch rules. The economics are
 * computed on the client (switching transport preference costs nothing).
 */

export const OPEN_JAW_MAX_CREDITS = 2;
/** Alternative return airports per comparison (plus the home airport = two arrival airports per request). */
export const OPEN_JAW_MAX_ALTERNATIVES = 1;

export type OpenJawLookup = {
  offerId: string;
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  baselinePerPersonCzk: number;
  returnAirports: string[];
  outbound: EurotripLeg[];
  inbound: EurotripLeg[];
  creditsUsed: number;
  cacheHits: number;
};

/** The airports to ask for: the user's choice, or nearby airports with a known transfer. */
export function resolveReturnAirports(origin: string, destination: string, requested: string[] | undefined, env: NodeJS.ProcessEnv = process.env): string[] {
  const table = groundTransportTable(env);
  const valid = (code: string) => /^[A-Z]{3}$/.test(code) && code !== origin && code !== destination;
  const chosen = (requested && requested.length > 0 ? requested.map((c) => c.trim().toUpperCase()) : nearbyReturnAirports(origin, table)).filter(valid);
  return [...new Set(chosen)].slice(0, OPEN_JAW_MAX_ALTERNATIVES);
}

const inFlight = new Map<string, Promise<OpenJawLookup>>();

export function lookupOpenJaw(offerId: string, requested?: string[]): Promise<OpenJawLookup> {
  const key = `${offerId}:${(requested ?? []).join(",")}`;
  const running = inFlight.get(key);
  if (running) return running;
  const task = run(offerId, requested).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

async function run(offerId: string, requested?: string[]): Promise<OpenJawLookup> {
  const client = getSerpApiClient();
  if (!client.isConfigured() || process.env.SERPAPI_ENABLED === "false") throw new SerpApiError("not_configured");
  const offer = (await getCatalogueRepository().read()).offers.find((o) => o.id === offerId);
  if (!offer) throw new SerpApiError("bad_request", "Nabídka už není v katalogu.");
  const now = new Date();
  if (offer.departDate <= now.toISOString().slice(0, 10)) throw new SerpApiError("bad_request", "Tento termín už nejde porovnat — odlet je příliš brzy.");

  const returnAirports = resolveReturnAirports(offer.origin, offer.destinationCode, requested);
  if (returnAirports.length === 0) throw new SerpApiError("bad_request", "Pro toto letiště neznáme žádné jiné letiště pro návrat.");
  const config = getSerpApiConfig();
  const budget = new CreditBudget(OPEN_JAW_MAX_CREDITS);
  const options = { category: "interactive" as const, manual: true, budget };

  const [out, back] = await Promise.all([
    flightsOneWay(client, config, { from: offer.origin, to: offer.destinationCode, date: offer.departDate, now }, options),
    flightsOneWay(client, config, { from: offer.destinationCode, to: [offer.origin, ...returnAirports].join(","), date: offer.returnDate, now }, options),
  ]);
  return {
    offerId: offer.id,
    origin: offer.origin,
    destination: offer.destinationCode,
    departDate: offer.departDate,
    returnDate: offer.returnDate,
    baselinePerPersonCzk: offer.priceCzk,
    returnAirports,
    outbound: out.legs,
    inbound: back.legs,
    creditsUsed: out.charged + back.charged,
    cacheHits: Number(out.fromCache) + Number(back.fromCache),
  };
}
