/**
 * QA ONLY — one named, pre-registered live SerpApi experiment per run (Phase 4 validation).
 *
 * Every request goes through the app's SerpApiClient: credit ledger, hard reservation, daily/hourly/
 * monthly limits and a per-experiment CreditBudget. Before sending, the free Account API is checked
 * and the run refuses when the account would drop below PROBE_FLOOR. Nothing is printed or written
 * that contains the API key or an authenticated URL: fixtures keep only the response body without
 * `search_metadata` URLs and `search_parameters`.
 *
 *   PROBE_FLOOR=157 PROBE_LOG=<notes>/phase4-credit-log.md PROBE_FIXTURES=<dir> \
 *   DISCOVERY_DATA_DIR=<real .data> SERPAPI_API_KEY=… \
 *   npx vite-node -c vitest.config.ts scripts/qa/live-probe.ts <experiment-id>
 *
 *   … live-probe.ts --list       (prints the catalogue, sends nothing)
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { getDiscoveryConfig } from "@/lib/discovery/config";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import { runDiscoveryScan } from "@/lib/discovery/scanner";
import { enabledProfiles } from "@/lib/discovery/serpapiProfiles";
import { parseEurotripRequest } from "@/lib/eurotrip/request";
import { searchTrips } from "@/lib/search/searchService";
import { searchEurotrip } from "@/lib/eurotrip/service";
import { CreditBudget } from "@/lib/serpapi/budget";
import { calendarParams, calendarToItineraries, type CalendarResponse } from "@/lib/serpapi/calendar";
import { getSerpApiClient, type SerpApiClient, type SerpApiParams } from "@/lib/serpapi/client";
import { exploreToItineraries, flightOptions, type ExploreResponse, type FlightsResponse } from "@/lib/serpapi/normalize";
import { exploreOneWayToLegs, flightsOneWayToLegs, type OneWayExploreResponse } from "@/lib/serpapi/oneWayNormalize";
import { exploreDurationFor } from "@/lib/serpapi/searchParams";

type Outcome = { offers: number; useful: string[]; note?: string; body?: unknown; /** How the Tripwise cache was used (default: bypassed). */ cache?: string };
type Experiment = {
  id: string;
  group: "long-haul" | "one-way" | "eurotrip" | "open-jaw" | "price";
  hypothesis: string;
  /** What each possible result decides. */
  decision: string;
  maxCredits: number;
  run(client: SerpApiClient, budget: CreditBudget): Promise<Outcome>;
};

const NOW = new Date();
const opts = (budget: CreditBudget) => ({ category: "testing" as const, manual: true, budget, noCache: true });
const price = (n: number | undefined) => (n === undefined ? "?" : `${Math.round(n)} Kč`);

async function single<T>(client: SerpApiClient, budget: CreditBudget, params: SerpApiParams): Promise<{ data: T; charged: number; empty: boolean }> {
  const res = await client.search<T>(params, opts(budget));
  return { data: res.data, charged: res.charged, empty: res.empty };
}

function exploreLongHaul(id: string, origin: string, hl: string, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group: "long-haul",
    hypothesis,
    decision,
    maxCredits: 1,
    async run(client, budget) {
      const duration = exploreDurationFor(10, 21);
      const res = await single<ExploreResponse>(client, budget, { engine: "google_travel_explore", departure_id: origin, arrival_area_id: "/m/0j0k", month: "0", travel_duration: duration.value, hl });
      const trips = exploreToItineraries(res.data, origin as never, { currency: "CZK", maxResults: 200 });
      const all = res.data.destinations ?? [];
      return { offers: trips.length, useful: trips.slice(0, 8).map((t) => `${t.destinationAirportCode} ${t.dates.depart} ${price(t.totalPrice)}`), note: `${all.length} destinations, ${trips.length} priced`, body: res.data };
    },
  };
}

function flightsRoundTrip(id: string, from: string, to: string, out: string, back: string, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group: "long-haul",
    hypothesis,
    decision,
    maxCredits: 1,
    async run(client, budget) {
      const res = await single<FlightsResponse>(client, budget, { engine: "google_flights", departure_id: from, arrival_id: to, outbound_date: out, return_date: back, type: "1", adults: "1" });
      const options = flightOptions(res.data);
      return {
        offers: options.length,
        useful: options.slice(0, 6).map((o) => `${o.flights?.map((f) => f.departure_airport?.id).join(">")}>${o.flights?.at(-1)?.arrival_airport?.id} ${price(o.price)} ${o.flights?.length ?? 0} seg`),
        note: res.data.price_insights ? `price_insights lowest ${price(res.data.price_insights.lowest_price)}, typical ${JSON.stringify(res.data.price_insights.typical_price_range ?? [])}` : undefined,
        body: res.data,
      };
    },
  };
}

function calendarRoundTrip(id: string, from: string, to: string, window: [string, string], nights: number, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group: "long-haul",
    hypothesis,
    decision,
    maxCredits: 1,
    async run(client, budget) {
      const params = calendarParams({ origin: from, destination: to, from: window[0], to: window[1], nights });
      const res = await single<CalendarResponse>(client, budget, params);
      const trips = calendarToItineraries(res.data, { origin: from, destination: to, currency: "CZK" });
      const sorted = [...trips].sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0));
      return { offers: trips.length, useful: sorted.slice(0, 6).map((t) => `${t.dates.depart}→${t.dates.return} ${price(t.totalPrice)}`), body: res.data };
    },
  };
}

function flightsOneWay(id: string, group: Experiment["group"], from: string, to: string, date: string, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group,
    hypothesis,
    decision,
    maxCredits: 1,
    async run(client, budget) {
      const res = await single<FlightsResponse>(client, budget, { engine: "google_flights", departure_id: from, arrival_id: to, outbound_date: date, type: "2", adults: "1" });
      const legs = flightsOneWayToLegs(res.data, { from: from.split(",")[0], to, date, adults: 1, currency: "CZK", now: NOW });
      const options = flightOptions(res.data);
      return {
        offers: options.length,
        useful: options.slice(0, 6).map((o) => `${o.flights?.[0]?.departure_airport?.id}>${o.flights?.at(-1)?.arrival_airport?.id} ${o.flights?.[0]?.departure_airport?.time ?? ""} ${price(o.price)}`),
        note: `${legs.length} legs normalised`,
        body: res.data,
      };
    },
  };
}

function exploreOneWay(id: string, from: string, month: string, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group: "eurotrip",
    hypothesis,
    decision,
    maxCredits: 1,
    async run(client, budget) {
      const res = await single<OneWayExploreResponse>(client, budget, { engine: "google_travel_explore", departure_id: from, arrival_area_id: "/m/02j9z", type: "2", month: String(Number(month.slice(5, 7))), adults: "1" });
      const legs = exploreOneWayToLegs(res.data, { from, adults: 1, currency: "CZK", now: NOW, minDate: month + "-01", maxLegMinutes: 600 });
      return { offers: legs.length, useful: legs.slice(0, 8).map((l) => `${l.from}>${l.to} ${l.date} ${price(l.priceCzk)}`), body: res.data };
    },
  };
}

function scanProfile(id: string, profileId: string, maxCredits: number, hypothesis: string, decision: string): Experiment {
  return {
    id,
    group: "long-haul",
    hypothesis,
    decision,
    maxCredits,
    async run(_client, budget) {
      const profiles = enabledProfiles().filter((p) => p.id === profileId);
      if (profiles.length === 0) throw new Error(`Profile ${profileId} is not enabled.`);
      const repository = getCatalogueRepository();
      const before = (await repository.read()).offers.length;
      const summary = await runDiscoveryScan({ repository, search: searchTrips, config: getDiscoveryConfig(), serpapi: { profiles, creditBudget: budget, deferUnproductive: false } });
      const after = await repository.read();
      const longHaul = after.offers.filter((o) => o.discoveredVia.includes("scan") && !["Itálie", "Španělsko", "Řecko", "Francie", "Portugalsko", "Chorvatsko", "Velká Británie", "Německo", "Polsko", "Rakousko", "Maďarsko", "Kypr", "Malta"].includes(o.country) && o.source.provider === "serpapi-explore" && (o.nights ?? 0) >= 9);
      return {
        offers: after.offers.length - before,
        useful: longHaul.slice(0, 8).map((o) => `${o.origin}>${o.destinationCode} ${o.city} ${o.departDate} ${o.nights}n ${price(o.priceCzk)}`),
        cache: "allowed (the app's normal scan path)",
        note: `catalogue ${before} → ${after.offers.length}; steps ${JSON.stringify(summary.profiles.map((p) => [p.profileId, p.status, p.charged ?? 0, p.added ?? 0, p.realOffers]) ?? [])}`,
      };
    },
  };
}

const EUROTRIP_FORM = { origins: ["PRG", "VIE"], dateMode: "next3", nightsMin: 7, nightsMax: 14, destinationsMin: 2, destinationsMax: 4, minNightsPerStop: 2, preferDirect: true, style: "any" };

const EXPERIMENTS: Experiment[] = [
  exploreLongHaul(
    "lh-explore-asia-cs",
    "PRG",
    "cs",
    "H1: the Asia Explore request (/m/0j0k) is answered with hl=cs (worked 03:32 UTC) but empty with hl=en (09:21 UTC); the tfs payload was identical.",
    "Priced destinations → run lh-explore-asia-en as the control. Empty → H1 rejected; long-haul Explore is unreliable regardless of hl, move to Google Flights seeds.",
  ),
  exploreLongHaul(
    "lh-explore-asia-en",
    "PRG",
    "en",
    "Control for H1: same request with the app default hl=en, run right after a successful hl=cs request.",
    "Empty while cs works → H1 confirmed: long-haul Explore uses hl=cs. Also works → empties are transient provider behaviour; keep hl, add seeds as a fallback.",
  ),
  scanProfile(
    "lh-scan-asia",
    "asia",
    2,
    "H1b: the discovery 'asia' profile now fills the catalogue with real long-haul offers: PRG is served from the response just cached by lh-explore-asia-en (same cache key as the 09:21 empty run), VIE costs 1 credit.",
    "Long-haul offers in the catalogue → 'Za hranice Evropy', long-haul watches and search can work from the catalogue; long-haul discovery is a rotation problem, not a provider dead end.",
  ),
  flightsRoundTrip(
    "lh-flights-prg-bkk",
    "PRG",
    "BKK",
    "2027-02-10",
    "2027-02-24",
    "H2: Google Flights (exact dates) returns long-haul round-trip prices for a seed destination even when Explore returns nothing.",
    "Priced options → seed rotation (one destination + date per credit) is a viable long-haul discovery strategy. Empty → long-haul stays search-only.",
  ),
  calendarRoundTrip(
    "lh-calendar-prg-cmb",
    "PRG",
    "CMB",
    ["2027-02-01", "2027-02-28"],
    14,
    "H3: the Flights Calendar returns a month of 14-night PRG–CMB prices for 1 credit (more observations per credit than Flights).",
    "Prices for many days → Calendar is the cheaper seed engine for long-haul observations. Empty → use Flights with exact dates.",
  ),
  {
    id: "obs-calendar-prg-bcn",
    group: "price",
    hypothesis: "H9: the round-trip Calendar on a European direct route (PRG–BCN, 3 nights, nonstop, Feb 2027) returns a month of prices — the depth source the observation strategy relies on (Calendar was empty for PRG–CMB and on 2026-12-04).",
    decision: "≥ 5 priced days → one Calendar credit gives route-period evidence; keep Calendar as the depth engine. Empty → depth must come from Ryanair fare finder (free) and Flights; revise the strategy.",
    maxCredits: 1,
    async run(client, budget) {
      const res = await single<CalendarResponse>(client, budget, calendarParams({ origin: "PRG", destination: "BCN", from: "2027-02-01", to: "2027-02-28", nights: 3, directOnly: true }));
      const trips = calendarToItineraries(res.data, { origin: "PRG", destination: "BCN", currency: "CZK", directOnly: true });
      const sorted = [...trips].sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0));
      return { offers: trips.length, useful: sorted.slice(0, 6).map((t) => `${t.dates.depart}→${t.dates.return} ${price(t.totalPrice)}`), body: res.data };
    },
  },
  {
    id: "price-verify-prg-nap",
    group: "price",
    hypothesis: "H10: an indicative Explore price in the catalogue (PRG–NAP 29.–31. 1. 2027, 1 599 Kč, observed 2026-12-03 19:40 UTC) still holds on Google Flights for the exact dates.",
    decision: "Within ±10 % → Explore prices are a fair 'orientační cena'; larger drift → shorten the Explore TTL or verify before labelling.",
    maxCredits: 1,
    async run(client, budget) {
      const res = await single<FlightsResponse>(client, budget, { engine: "google_flights", departure_id: "PRG", arrival_id: "NAP", outbound_date: "2027-01-29", return_date: "2027-01-31", type: "1", adults: "1" });
      const options = flightOptions(res.data);
      const cheapest = Math.min(...options.map((o) => o.price ?? Infinity));
      return {
        offers: options.length,
        useful: options.slice(0, 5).map((o) => `${o.flights?.[0]?.departure_airport?.time ?? ""} ${o.flights?.length ?? 0} seg ${price(o.price)}`),
        note: Number.isFinite(cheapest) ? `cheapest ${price(cheapest)} vs catalogue 1599 Kč (${Math.round(((cheapest - 1599) / 1599) * 100)} %)` : "no price",
        body: res.data,
      };
    },
  },
  flightsOneWay(
    "ow-flights-stn-prg",
    "one-way",
    "STN",
    "PRG",
    "2027-01-30",
    "H4: Google Flights one-way (type=2) works for a single arrival airport; the earlier empty STN→PRG,PED,BRQ,OSR,VIE call failed because of the multi-airport arrival list.",
    "Options → one-way works; open-jaw must query one return airport per request (or ≤ 2). Empty → one-way Flights unreliable for this route/date, check BCN.",
  ),
  flightsOneWay(
    "ow-flights-prg-bcn",
    "one-way",
    "PRG",
    "BCN",
    "2027-02-12",
    "H5: one-way Google Flights from a home airport to a major destination returns options (provider capability baseline).",
    "Options → one-way supported; Eurotrip refresh-leg and open-jaw outbound are sound. Empty → one-way capability is not established.",
  ),
  flightsOneWay(
    "ow-flights-bcn-multi",
    "open-jaw",
    "BCN",
    "PRG,VIE",
    "2027-02-19",
    "H6: one-way with two comma-separated arrival airports returns flights to each airport (what open-jaw needs, with a short list).",
    "Both airports present → open-jaw can use ≤ 2 airports per request. Empty or one airport only → one request per airport.",
  ),
  exploreOneWay(
    "et-explore-bgy-ow",
    "BGY",
    "2027-02",
    "H7: one-way Explore from BGY (Europe) is empty like the round-trip calls (3× empty), so Eurotrip onward legs from BGY need another engine.",
    "Empty → treat BGY (and VCE) as Explore-dead hubs: Calendar/Flights fallback or avoid as stops. Offers → BGY round-trip emptiness does not affect Eurotrip.",
  ),
  {
    id: "et-search-prg-vie",
    group: "eurotrip",
    hypothesis: "H8: a real Eurotrip search (PRG+VIE, next 3 months, 7–14 nights, 2–4 stops, min 2 nights per stop, prefer direct) finds complete itineraries within the 6-credit cap.",
    decision: "Complete itineraries → planner validated live; record credits per itinerary. None → diagnostics decide (empty hubs, budget, horizon).",
    maxCredits: 6,
    async run() {
      const parsed = parseEurotripRequest(EUROTRIP_FORM, NOW, { maxDestinations: 4 });
      if (!parsed.ok) throw new Error(parsed.error);
      const result = await searchEurotrip(parsed.request);
      const d = result.diagnostics;
      return {
        offers: result.cards.length,
        useful: result.cards.slice(0, 5).map((c) => `${c.itinerary.legs.map((l) => `${l.from}>${l.to} ${l.date}`).join(" | ")} = ${price(c.itinerary.legs.reduce((s, l) => s + l.priceCzk, 0))}`),
        cache: "allowed (the app's normal search path)",
        note: d ? `credits ${d.creditsUsed}/${d.creditCap}, calls ${d.providerCalls}, cache ${d.cacheHits}, stopped ${d.stoppedReason ?? "-"}, complete ${d.completeRoutes ?? "?"}, partial ${d.partialRoutes ?? "?"}` : result.message,
      };
    },
  },
];

function sanitize(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const { search_metadata, search_parameters, serpapi_pagination, ...rest } = body as Record<string, unknown>;
  void search_parameters;
  void serpapi_pagination;
  const meta = (search_metadata ?? {}) as Record<string, unknown>;
  return { search_metadata: { status: meta.status, processed_at: meta.processed_at, total_time_taken: meta.total_time_taken }, ...rest };
}

async function main() {
  const id = process.argv[2];
  if (!id || id === "--list") {
    for (const e of EXPERIMENTS) console.log(`${e.id.padEnd(22)} ${e.group.padEnd(9)} ≤${e.maxCredits}  ${e.hypothesis}`);
    return;
  }
  const experiment = EXPERIMENTS.find((e) => e.id === id);
  if (!experiment) throw new Error(`Unknown experiment ${id} (use --list).`);
  const floor = Number(process.env.PROBE_FLOOR);
  if (!Number.isFinite(floor) || floor <= 0) throw new Error("Set PROBE_FLOOR (the account must keep at least this many searches).");
  const logFile = process.env.PROBE_LOG;
  const fixtures = process.env.PROBE_FIXTURES;
  if (!logFile || !fixtures) throw new Error("Set PROBE_LOG and PROBE_FIXTURES.");

  const client = getSerpApiClient();
  if (!client.isConfigured()) throw new Error("SerpApi key is not configured.");
  const before = await client.refreshAccount(true);
  const left = before?.totalSearchesLeft;
  if (left === undefined) throw new Error("Account API did not answer — refusing to send paid requests.");
  if (left - experiment.maxCredits < floor) throw new Error(`Refused: ${left} left, experiment may use ${experiment.maxCredits}, floor ${floor}.`);
  const budgetBefore = await client.budgetSummary();

  const budget = new CreditBudget(experiment.maxCredits);
  const started = Date.now();
  let outcome: Outcome;
  let error: string | undefined;
  try {
    outcome = await experiment.run(client, budget);
  } catch (e) {
    error = e instanceof Error ? e.message.replace(/api_key=[^&\s]+/g, "api_key=[redacted]") : String(e);
    outcome = { offers: 0, useful: [] };
  }
  const after = await client.refreshAccount(true);
  const budgetAfter = await client.budgetSummary();
  const ledgerCharged = budgetAfter.usedThisMonth - budgetBefore.usedThisMonth;
  const accountCharged = before && after && before.thisMonthUsage !== undefined && after.thisMonthUsage !== undefined ? after.thisMonthUsage - before.thisMonthUsage : undefined;

  await mkdir(fixtures, { recursive: true });
  if (outcome.body !== undefined) await writeFile(path.join(fixtures, `${experiment.id}.json`), JSON.stringify(sanitize(outcome.body), null, 1));
  const line = [
    `### ${new Date().toISOString().slice(0, 16)}Z — ${experiment.id} (${experiment.group})`,
    `- Hypothesis: ${experiment.hypothesis}`,
    `- Charged: ledger ${ledgerCharged}, account ${accountCharged ?? "?"} (left ${left} → ${after?.totalSearchesLeft ?? "?"}); budget used ${budget.used}/${experiment.maxCredits}; cache: ${outcome.cache ?? "bypassed (noCache)"}`,
    `- Result: ${error ? `ERROR ${error}` : `${outcome.offers} offers${outcome.note ? ` — ${outcome.note}` : ""}`} (${Math.round((Date.now() - started) / 1000)} s)`,
    ...(outcome.useful.length ? [`- Useful: ${outcome.useful.join("; ")}`] : []),
    `- Decision rule: ${experiment.decision}`,
    "",
  ].join("\n");
  await appendFile(logFile, line + "\n");
  console.log(line);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
