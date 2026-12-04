import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { DEFAULT_PREFERENCES, searchDefaults } from "@/lib/preferences/model";
import { buildSearchRequest } from "@/lib/search/searchService";
import type { FlightSegment } from "@/lib/search/types";
import { destinationDraft, draftFromSavedSearch, draftFromSearchRequest, exactFlightDraft, similarHolidayDraft } from "../drafts";
import { isMeaningfulDrop, matchRule, runWatchCheck, usableOffers } from "../matching";
import { migrateFavouriteWatches, migratedRuleId, type WatchedFavourite } from "../migration";
import { createRule, defaultCriteria, EMPTY_WATCH_STATE, migrateWatchState, type WatchRule, type WatchRuleDraft, type WatchState } from "../model";
import { createMemoryWatchRepository } from "../repository";
import { scopeOfCountry } from "../scope";
import { addRule, badgeCount, markEventsRead, removeRule, setRuleStatus, unreadEvents } from "../state";

const NOW = new Date("2026-12-04T10:00:00Z");
const LATER = new Date("2026-12-04T16:00:00Z");

function seg(origin: string, destination: string, dep: string, arr: string, flightNumber: string): FlightSegment {
  return { origin, destination, departureDateTime: dep, arrivalDateTime: arr, flightNumber };
}

let seq = 0;
function offer(patch: Partial<Omit<CatalogueOffer, "flight">> & { flight?: Partial<CatalogueOffer["flight"]> } = {}): CatalogueOffer {
  seq += 1;
  const departDate = patch.departDate ?? "2027-01-20";
  const returnDate = patch.returnDate ?? "2027-01-24";
  const { flight, ...rest } = patch;
  return {
    id: `prg-bcn-${departDate}-${returnDate}-fr-${seq}`,
    origin: "PRG",
    originCity: "Praha",
    destinationCode: "BCN",
    city: "Barcelona",
    country: "Španělsko",
    categories: ["sea", "city"],
    departDate,
    returnDate,
    nights: 4,
    priceCzk: 2000,
    totalTripEstimateCzk: 9000,
    weather: { maxTempC: 16, confidence: "climate" },
    flight: {
      airline: "Ryanair",
      direct: true,
      outbound: [seg("PRG", "BCN", `${departDate}T08:00`, `${departDate}T10:20`, "FR1")],
      inbound: [seg("BCN", "PRG", `${returnDate}T11:00`, `${returnDate}T13:20`, "FR2")],
      departureTime: "08:00",
      returnTime: "11:00",
      completeness: "complete",
      ...flight,
    },
    source: { provider: "serpapi-flights", sourceName: "Google Flights", sourceConfidence: "cached", availabilityStatus: "indicative", priceStatus: "cached", url: "https://example.test", linkType: "search", warnings: [] },
    discoveredVia: ["scan"],
    firstSeenAt: "2026-12-04T08:00:00Z",
    lastCheckedAt: "2026-12-04T08:00:00Z",
    expiresAt: "2026-12-07T08:00:00Z",
    priceHistory: [{ at: "2026-12-04T08:00:00Z", priceCzk: patch.priceCzk ?? 2000, source: "scan" }],
    ...rest,
  };
}

/** Same offer re-checked later with another price (same id = same itinerary). */
const repriced = (o: CatalogueOffer, priceCzk: number, at = "2026-12-04T15:00:00Z"): CatalogueOffer => ({ ...o, priceCzk, lastCheckedAt: at, priceHistory: [...o.priceHistory, { at, priceCzk, source: "scan" }] });

function stateWith(...drafts: WatchRuleDraft[]): WatchState {
  return drafts.reduce((state, draft) => addRule(state, draft, NOW).state, EMPTY_WATCH_STATE);
}

const prefs = { defaultOrigins: ["PRG" as const], adults: 2, preferDirect: false };
const flexible = (kind: "destination" | "holiday" | "opportunity", criteria: Parameters<typeof defaultCriteria>[0]): WatchRuleDraft => ({ kind, title: kind, criteria: defaultCriteria(criteria) });

describe("exact flight watch", () => {
  const watched = offer({ priceCzk: 2000 });

  it("tracks the same itinerary and records its own price history", () => {
    const state = stateWith(exactFlightDraft(watched, prefs));
    const first = runWatchCheck({ state, offers: [watched], now: NOW });
    expect(first.newEvents).toEqual([]);
    expect(first.state.offerHistory[watched.id]).toEqual([{ at: NOW.toISOString(), priceCzk: 2000 }]);
    const second = runWatchCheck({ state: first.state, offers: [repriced(watched, 1950)], now: LATER });
    expect(second.newEvents).toEqual([]); // 50 Kč is not meaningful
    expect(second.state.offerHistory[watched.id].map((p) => p.priceCzk)).toEqual([2000, 1950]);
    expect(second.state.rules[0].lastCheckedAt).toBe(LATER.toISOString());
  });

  it("raises a price drop for a meaningful decrease and moves the baseline", () => {
    const state = stateWith(exactFlightDraft(watched, prefs));
    const result = runWatchCheck({ state, offers: [repriced(watched, 1700)], now: NOW });
    expect(result.newEvents.map((e) => [e.kind, e.priceCzk, e.previousPriceCzk])).toEqual([["price-drop", 1700, 2000]]);
    expect(result.state.rules[0].baselinePriceCzk).toBe(1700);
    expect(result.state.rules[0].kind === "exact-flight" && result.state.rules[0].exact.snapshot.priceCzk).toBe(1700);
  });

  it("does not treat changed flights under the same id as the watched itinerary", () => {
    const state = stateWith(exactFlightDraft(watched, prefs));
    const changed = { ...repriced(watched, 1000), flight: { ...watched.flight, outbound: [seg("PRG", "BCN", "2027-01-20T18:00", "2027-01-20T20:20", "FR9")] } };
    const result = runWatchCheck({ state, offers: [changed], now: NOW });
    const match = matchRule(state.rules[0], usableOffers([changed], NOW), NOW);
    expect(match.kind === "exact" && match.availability).toBe("changed");
    expect(result.newEvents).toEqual([]);
  });

  it("finds better dates of the same trip (meaningfully cheaper)", () => {
    const state = stateWith(exactFlightDraft(watched, prefs));
    const cheaperDates = offer({ departDate: "2027-01-27", returnDate: "2027-01-31", priceCzk: 1500 });
    const slightlyCheaper = offer({ departDate: "2027-02-03", returnDate: "2027-02-07", priceCzk: 1900 });
    const result = runWatchCheck({ state, offers: [watched, cheaperDates, slightlyCheaper], now: NOW });
    expect(result.newEvents.map((e) => [e.kind, e.offer?.offerId])).toEqual([["better-dates", cheaperDates.id]]);
  });

  it("finds a better connection on the same dates at a comparable price (≤ +5 %)", () => {
    const withStop = offer({
      priceCzk: 2000,
      flight: {
        direct: false,
        outbound: [seg("PRG", "MUC", "2027-01-20T06:00", "2027-01-20T07:00", "LH1"), seg("MUC", "BCN", "2027-01-20T09:00", "2027-01-20T11:00", "LH2")],
      },
    });
    const state = stateWith(exactFlightDraft(withStop, prefs));
    const direct = offer({ priceCzk: 2090 });
    const tooExpensive = offer({ priceCzk: 2200 });
    const result = runWatchCheck({ state, offers: [withStop, direct, tooExpensive], now: NOW });
    expect(result.newEvents.map((e) => [e.kind, e.offer?.offerId])).toEqual([["better-connection", direct.id]]);
  });
});

describe("target reached", () => {
  it("fires once when the exact flight reaches the target", () => {
    const watched = offer({ priceCzk: 2000 });
    const draft = exactFlightDraft(watched, prefs);
    const state = stateWith({ ...draft, criteria: { ...draft.criteria, targetPriceCzk: 1900 } });
    const first = runWatchCheck({ state, offers: [repriced(watched, 1880)], now: NOW });
    expect(first.newEvents.map((e) => e.kind)).toEqual(["target-reached"]);
    const again = runWatchCheck({ state: first.state, offers: [repriced(watched, 1850, "2026-12-04T15:30:00Z")], now: LATER });
    expect(again.newEvents).toEqual([]);
  });

  it("compares with the whole-trip estimate when the budget is per trip", () => {
    const watched = offer({ priceCzk: 2000, totalTripEstimateCzk: 8000 });
    const draft = exactFlightDraft(watched, prefs);
    const state = stateWith({ ...draft, criteria: { ...draft.criteria, targetPriceCzk: 8500, budgetKind: "total" } });
    expect(runWatchCheck({ state, offers: [watched], now: NOW }).newEvents.map((e) => [e.kind, e.priceCzk])).toEqual([["target-reached", 8000]]);
  });
});

describe("meaningful price decrease (10 % AND 200 Kč per person)", () => {
  const t = { percent: 10, minCzk: 200 };
  it("applies both boundaries inclusively", () => {
    expect(isMeaningfulDrop(2000, 1800, t)).toBe(true); // exactly 10 % and 200 Kč
    expect(isMeaningfulDrop(2000, 1801, t)).toBe(false); // 199 Kč
    expect(isMeaningfulDrop(3000, 2750, t)).toBe(false); // 250 Kč but 8.3 %
    expect(isMeaningfulDrop(1500, 1350, t)).toBe(false); // 10 % but 150 Kč
    expect(isMeaningfulDrop(3000, 2700, t)).toBe(true);
    expect(isMeaningfulDrop(2000, 2100, t)).toBe(false);
  });

  it("is configurable per rule", () => {
    const watched = offer({ priceCzk: 2000 });
    const draft = exactFlightDraft(watched, prefs);
    const state = stateWith({ ...draft, criteria: { ...draft.criteria, priceDrop: { percent: 5, minCzk: 50 } } });
    expect(runWatchCheck({ state, offers: [repriced(watched, 1900)], now: NOW }).newEvents.map((e) => e.kind)).toEqual(["price-drop"]);
  });
});

describe("destination watch", () => {
  it("matches the destination under the target price in the window ('Barcelona na jaře pod 2 500 Kč')", () => {
    const spring = offer({ departDate: "2027-04-10", returnDate: "2027-04-14", priceCzk: 2300 });
    const springExpensive = offer({ departDate: "2027-04-17", returnDate: "2027-04-21", priceCzk: 2600 });
    const winter = offer({ departDate: "2027-01-10", returnDate: "2027-01-14", priceCzk: 1200 });
    const rome = offer({ destinationCode: "FCO", city: "Řím", country: "Itálie", departDate: "2027-04-10", returnDate: "2027-04-14", priceCzk: 1000 });
    const state = stateWith(flexible("destination", { destination: { label: "Barcelona", city: "Barcelona", country: "Španělsko" }, dates: { mode: "window", from: "2027-03-20", to: "2027-06-20" }, targetPriceCzk: 2500 }));
    const result = runWatchCheck({ state, offers: [spring, springExpensive, winter, rome], now: NOW });
    expect(result.newEvents.map((e) => [e.kind, e.offer?.offerId])).toEqual([["new-match", spring.id]]);
  });

  it("raises a price drop when the best match gets meaningfully cheaper", () => {
    const o = offer({ priceCzk: 2400 });
    const state = stateWith(flexible("destination", { destination: { label: "Barcelona", codes: ["BCN"] }, targetPriceCzk: 2500 }));
    const first = runWatchCheck({ state, offers: [o], now: NOW });
    expect(first.newEvents.map((e) => e.kind)).toEqual(["new-match"]);
    const second = runWatchCheck({ state: first.state, offers: [repriced(o, 2000)], now: LATER });
    expect(second.newEvents.map((e) => [e.kind, e.previousPriceCzk, e.priceCzk])).toEqual([["price-drop", 2400, 2000]]);
    expect(second.state.ruleHistory[state.rules[0].id].map((p) => p.priceCzk)).toEqual([2400, 2000]);
  });
});

describe("destination typed in the editor", () => {
  it("matches a city, a country or an airport code (diacritics-insensitive)", () => {
    const bcn = offer();
    const rome = offer({ destinationCode: "FCO", city: "Řím", country: "Itálie" });
    const byPlace = (place: string) => {
      const m = matchRule(createRule(flexible("destination", { destination: { label: place, place } }), NOW), [bcn, rome], NOW);
      return m.kind === "flexible" ? m.matches.map((o) => o.city) : [];
    };
    expect(byPlace("italie")).toEqual(["Řím"]);
    expect(byPlace("Barcelona")).toEqual(["Barcelona"]);
    expect(byPlace("fco")).toEqual(["Řím"]);
    expect(byPlace("Paříž")).toEqual([]);
  });
});

describe("holiday watch", () => {
  it("matches holiday type, month and nights", () => {
    const sea = offer({ departDate: "2027-01-10", returnDate: "2027-01-15", nights: 5, categories: ["sea"], priceCzk: 2500 });
    const city = offer({ destinationCode: "VIE", city: "Budapešť", country: "Maďarsko", categories: ["city"], departDate: "2027-01-10", returnDate: "2027-01-15", nights: 5 });
    const tooShort = offer({ departDate: "2027-01-10", returnDate: "2027-01-12", nights: 2, categories: ["sea"] });
    const otherMonth = offer({ departDate: "2027-02-10", returnDate: "2027-02-15", nights: 5, categories: ["sea"] });
    const state = stateWith(flexible("holiday", { holidayType: "sea", dates: { mode: "month", month: "2027-01" }, minNights: 4, maxNights: 6, targetPriceCzk: 3000 }));
    const result = runWatchCheck({ state, offers: [sea, city, tooShort, otherMonth], now: NOW });
    expect(result.newEvents.map((e) => e.offer?.offerId)).toEqual([sea.id]);
  });

  it("similar-holiday draft from an offer matches that offer", () => {
    const o = offer({ categories: ["sea"], nights: 4 });
    const state = stateWith(similarHolidayDraft(o, prefs));
    const match = matchRule(state.rules[0], [o], NOW);
    expect(match.kind === "flexible" && match.matches.map((m) => m.id)).toEqual([o.id]);
    expect(state.rules[0].criteria.passengers).toBe(2);
  });
});

describe("general opportunity watch", () => {
  it("anything from the given airports under the price, one alert per destination", () => {
    const a = offer({ priceCzk: 900 });
    const aOtherDate = offer({ departDate: "2027-02-01", returnDate: "2027-02-04", priceCzk: 950 });
    const b = offer({ destinationCode: "FCO", city: "Řím", country: "Itálie", priceCzk: 1100 });
    const fromVienna = offer({ origin: "VIE", destinationCode: "MLA", city: "Malta", country: "Malta", priceCzk: 500 });
    const expensive = offer({ destinationCode: "LIS", city: "Lisabon", country: "Portugalsko", priceCzk: 3000 });
    const state = stateWith(flexible("opportunity", { origins: ["PRG"], targetPriceCzk: 1500 }));
    const result = runWatchCheck({ state, offers: [a, aOtherDate, b, fromVienna, expensive], now: NOW });
    expect(result.newEvents.map((e) => e.offer?.city)).toEqual(["Barcelona", "Řím"]);
    // The other Barcelona date is a known match: it never alerts later.
    expect(runWatchCheck({ state: result.state, offers: [a, aOtherDate, b], now: LATER }).newEvents).toEqual([]);
  });
});

describe("worldwide / exotic scope", () => {
  const bangkok = offer({ origin: "VIE", destinationCode: "BKK", city: "Bangkok", country: "Thajsko", categories: ["city", "warm"], nights: 12, departDate: "2027-02-01", returnDate: "2027-02-13", priceCzk: 14500, weather: { maxTempC: 33, confidence: "climate" } });
  const cancun = offer({ origin: "PRG", destinationCode: "CUN", city: "Cancún", country: "Mexiko", categories: ["sea", "warm"], nights: 10, departDate: "2027-02-05", returnDate: "2027-02-15", priceCzk: 16900, weather: { maxTempC: 29, confidence: "climate" } });
  const malaga = offer({ destinationCode: "AGP", city: "Málaga", country: "Španělsko", categories: ["sea"], priceCzk: 2100, weather: { maxTempC: 18, confidence: "climate" } });

  it("derives the scope from the country (unknown = no scope)", () => {
    expect(scopeOfCountry("Thajsko")).toBe("exotic");
    expect(scopeOfCountry("Spain")).toBe("europe");
    expect(scopeOfCountry("")).toBeUndefined();
  });

  it("exotic scope only matches long-haul offers", () => {
    const state = stateWith(flexible("holiday", { origins: ["PRG", "VIE"], holidayType: "warm", scope: "exotic", targetPriceCzk: 18000 }));
    const result = runWatchCheck({ state, offers: [bangkok, cancun, malaga], now: NOW });
    expect(result.newEvents.map((e) => e.offer?.city).sort()).toEqual(["Bangkok", "Cancún"]);
  });

  it("world scope includes Europe and beyond; europe scope excludes exotic", () => {
    const world = matchRule(createRule(flexible("opportunity", { targetPriceCzk: 20000 }), NOW), [bangkok, malaga], NOW);
    const europe = matchRule(createRule(flexible("opportunity", { targetPriceCzk: 20000, scope: "europe" }), NOW), [bangkok, malaga], NOW);
    expect(world.kind === "flexible" && world.matches.length).toBe(2);
    expect(europe.kind === "flexible" && europe.matches.map((m) => m.city)).toEqual(["Málaga"]);
  });

  it("an unknown region is uncertain for a scoped rule", () => {
    const unknownCountry = offer({ destinationCode: "XQZ", city: "Neznámo", country: "" });
    const match = matchRule(createRule(flexible("opportunity", { scope: "europe" }), NOW), [unknownCountry], NOW);
    expect(match.kind === "flexible" && match.uncertain.map((u) => u.reasons)).toEqual([["neznámá oblast"]]);
  });
});

describe("eurotrip kind (stored snapshots only)", () => {
  const draft: WatchRuleDraft = { kind: "eurotrip", title: "Eurotrip", criteria: defaultCriteria({ targetPriceCzk: 9000 }), eurotrip: { eurotripId: "et-1" } };

  it("does nothing without a provided snapshot", () => {
    const result = runWatchCheck({ state: stateWith(draft), offers: [offer()], now: NOW });
    expect(result.newEvents).toEqual([]);
    expect(result.state.rules[0].baselinePriceCzk).toBeUndefined();
  });

  it("compares stored snapshots: baseline, drop, target", () => {
    const first = runWatchCheck({ state: stateWith(draft), offers: [], eurotrips: [{ eurotripId: "et-1", priceCzk: 11000, at: NOW.toISOString() }], now: NOW });
    expect(first.newEvents).toEqual([]);
    expect(first.state.rules[0].baselinePriceCzk).toBe(11000);
    const second = runWatchCheck({ state: first.state, offers: [], eurotrips: [{ eurotripId: "et-1", priceCzk: 8800, at: LATER.toISOString() }], now: LATER });
    expect(second.newEvents.map((e) => e.kind).sort()).toEqual(["price-drop", "target-reached"]);
    expect(second.newEvents.every((e) => e.eurotripId === "et-1" && e.offer === undefined)).toBe(true);
  });
});

describe("duplicate notification prevention", () => {
  it("never repeats the same alert after reload, read or deletion of the event", () => {
    const o = offer({ priceCzk: 1000 });
    const repo = createMemoryWatchRepository(stateWith(flexible("opportunity", { targetPriceCzk: 1500 })));
    const check = () => runWatchCheck({ state: repo.read(), offers: [o], now: NOW });
    const first = check();
    expect(first.newEvents).toHaveLength(1);
    // Simulate a reload: serialize and read back through the migration.
    repo.update(() => migrateWatchState(JSON.parse(JSON.stringify(first.state))) as WatchState);
    expect(check().newEvents).toEqual([]);
    repo.update((s) => markEventsRead(s, "all", NOW));
    expect(check().newEvents).toEqual([]);
    repo.update((s) => ({ ...s, events: [] }));
    expect(check().newEvents).toEqual([]);
  });

  it("small price moves inside the same bucket do not re-alert", () => {
    const watched = offer({ priceCzk: 2000 });
    const state = stateWith(exactFlightDraft(watched, prefs));
    const first = runWatchCheck({ state, offers: [repriced(watched, 1750)], now: NOW });
    // Baseline moved to 1750: a further 1740 is not a new meaningful drop.
    expect(runWatchCheck({ state: first.state, offers: [repriced(watched, 1740, "2026-12-04T15:10:00Z")], now: LATER }).newEvents).toEqual([]);
  });
});

describe("missing data handling", () => {
  it("unknown direct-ness fails a direct-only rule (uncertain, no alert)", () => {
    const outboundOnly = offer({ priceCzk: 900, flight: { completeness: "outbound-only", inbound: [] } });
    const state = stateWith(flexible("opportunity", { directOnly: true, targetPriceCzk: 1500 }));
    const result = runWatchCheck({ state, offers: [outboundOnly], now: NOW });
    expect(result.newEvents).toEqual([]);
    const match = result.matches[state.rules[0].id];
    expect(match.kind === "flexible" && match.uncertain[0].reasons).toEqual(["nevíme, zda je let přímý"]);
  });

  it("unknown temperature fails a min-temperature rule", () => {
    const noWeather = offer({ weather: undefined, priceCzk: 900 });
    const state = stateWith(flexible("opportunity", { minTemperatureC: 20, targetPriceCzk: 1500 }));
    const result = runWatchCheck({ state, offers: [noWeather], now: NOW });
    expect(result.newEvents).toEqual([]);
    expect(result.matches[state.rules[0].id].kind === "flexible" && (result.matches[state.rules[0].id] as { uncertain: unknown[] }).uncertain).toHaveLength(1);
  });

  it("unknown whole-trip estimate fails a total-budget rule", () => {
    const noTotal = offer({ totalTripEstimateCzk: undefined, priceCzk: 900 });
    const state = stateWith(flexible("opportunity", { targetPriceCzk: 10000, budgetKind: "total" }));
    expect(runWatchCheck({ state, offers: [noTotal], now: NOW }).newEvents).toEqual([]);
  });

  it("a known connecting flight fails a direct-only rule", () => {
    const connecting = offer({ flight: { direct: false } });
    const match = matchRule(createRule(flexible("opportunity", { directOnly: true }), NOW), [connecting], NOW);
    expect(match.kind === "flexible" && [match.matches.length, match.uncertain.length]).toEqual([0, 0]);
  });
});

describe("excluded offers", () => {
  it("expired, mock, sandbox/test and search-only offers never match", () => {
    const expired = offer({ expiresAt: "2026-12-04T09:00:00Z", priceCzk: 500 });
    const mock = offer({ priceCzk: 500, source: { ...offer().source, provider: "mock", sourceConfidence: "demo", availabilityStatus: "mock" } });
    const sandbox = offer({ priceCzk: 500, source: { ...offer().source, provider: "duffel", sourceConfidence: "official-test" } });
    const searchOnly = offer({ priceCzk: 500, source: { ...offer().source, provider: "airline-search-link", sourceConfidence: "search-only" } });
    const zero = offer({ priceCzk: 0 });
    const state = stateWith(flexible("opportunity", { targetPriceCzk: 1500 }));
    expect(runWatchCheck({ state, offers: [expired, mock, sandbox, searchOnly, zero], now: NOW }).newEvents).toEqual([]);
  });

  it("an expired exact flight is unavailable and raises nothing", () => {
    const watched = offer({ expiresAt: "2026-12-04T09:00:00Z" });
    const state = stateWith(exactFlightDraft(watched, prefs));
    const result = runWatchCheck({ state, offers: [repriced(watched, 900)], now: NOW });
    expect(result.newEvents).toEqual([]);
    expect(result.matches[state.rules[0].id]).toMatchObject({ kind: "exact", availability: "unavailable" });
  });
});

describe("rule status", () => {
  it("paused rules are ignored (no alerts, no check time)", () => {
    const base = stateWith(flexible("opportunity", { targetPriceCzk: 1500 }));
    const paused = setRuleStatus(base, base.rules[0].id, "paused", NOW);
    const result = runWatchCheck({ state: paused, offers: [offer({ priceCzk: 900 })], now: NOW });
    expect(result.newEvents).toEqual([]);
    expect(result.state.rules[0].lastCheckedAt).toBeUndefined();
    // Resumed → alerts again.
    const resumed = setRuleStatus(result.state, base.rules[0].id, "active", NOW);
    expect(runWatchCheck({ state: resumed, offers: [offer({ priceCzk: 900 })], now: NOW }).newEvents).toHaveLength(1);
  });

  it("rules whose dates are in the past end automatically", () => {
    const past = stateWith(flexible("holiday", { dates: { mode: "window", from: "2026-11-01", to: "2026-11-30" } }));
    expect(past.rules[0].status).toBe("ended");
    const exact = stateWith(exactFlightDraft(offer({ departDate: "2026-12-10", returnDate: "2026-12-14" }), prefs));
    expect(exact.rules[0].status).toBe("active");
    const result = runWatchCheck({ state: exact, offers: [], now: new Date("2026-12-11T08:00:00Z") });
    expect(result.state.rules[0]).toMatchObject({ status: "ended", endedReason: "past" });
  });

  it("deleting a rule removes its events, unread count and badge falls back to active rules", () => {
    let state = stateWith(flexible("opportunity", { targetPriceCzk: 1500 }), flexible("holiday", { holidayType: "sea", targetPriceCzk: 3000 }));
    state = runWatchCheck({ state, offers: [offer({ priceCzk: 900 })], now: NOW }).state;
    expect(badgeCount(state)).toEqual({ count: 2, kind: "unread" });
    const opportunity = state.rules.find((r) => r.kind === "opportunity") as WatchRule;
    state = removeRule(state, opportunity.id);
    expect(unreadEvents(state)).toHaveLength(1);
    state = markEventsRead(state, "all", NOW);
    expect(badgeCount(state)).toEqual({ count: 1, kind: "active" });
  });
});

describe("duplicate rule prevention", () => {
  it("adding an equivalent rule keeps one rule, whatever the title or origin order", () => {
    const first = addRule(EMPTY_WATCH_STATE, { kind: "destination", title: "Kypr", criteria: defaultCriteria({ origins: ["PRG", "VIE"], targetPriceCzk: 2000, destination: { label: "Kypr", place: "Kypr" } }) }, NOW);
    const again = addRule(first.state, { kind: "destination", title: "Výhodné výlety", criteria: defaultCriteria({ origins: ["VIE", "PRG"], targetPriceCzk: 2000, destination: { label: "Kypr", place: "Kypr" } }) }, LATER);
    expect(again.duplicate).toBe(true);
    expect(again.state).toBe(first.state);
    expect(again.rule.id).toBe(first.rule.id);
  });

  it("different criteria, kind or target are separate rules", () => {
    const base = addRule(EMPTY_WATCH_STATE, flexible("opportunity", { targetPriceCzk: 1000 }), NOW).state;
    expect(addRule(base, flexible("opportunity", { targetPriceCzk: 1200 }), NOW).duplicate).toBe(false);
    expect(addRule(base, flexible("holiday", { targetPriceCzk: 1000 }), NOW).duplicate).toBe(false);
    const a = exactFlightDraft(offer({ id: "a" }), prefs);
    const withA = addRule(EMPTY_WATCH_STATE, a, NOW).state;
    expect(addRule(withA, exactFlightDraft(offer({ id: "b" }), prefs), NOW).duplicate).toBe(false);
    expect(addRule(withA, a, NOW).duplicate).toBe(true);
  });

  it("an ended rule does not block a new one", () => {
    const draft = flexible("opportunity", { targetPriceCzk: 1000 });
    const first = addRule(EMPTY_WATCH_STATE, draft, NOW);
    const ended = setRuleStatus(first.state, first.rule.id, "ended", NOW);
    expect(addRule(ended, draft, NOW).duplicate).toBe(false);
  });
});

describe("migration from favourites", () => {
  const watchedOffer = offer({ priceCzk: 1800 });
  const plainOffer = offer({ priceCzk: 1200 });
  const favourites: WatchedFavourite[] = [
    { id: watchedOffer.id, savedAt: "2026-11-20T10:00:00Z", priceAtSave: 2100, watch: true, snapshot: watchedOffer },
    { id: plainOffer.id, savedAt: "2026-11-21T10:00:00Z", priceAtSave: 1200, watch: false, snapshot: plainOffer },
  ];

  it("creates exact-flight rules for watched favourites only, once", () => {
    const copy = JSON.parse(JSON.stringify(favourites));
    const once = migrateFavouriteWatches(EMPTY_WATCH_STATE, favourites, NOW, 2);
    expect(once.rules).toHaveLength(1);
    expect(once.rules[0]).toMatchObject({ id: migratedRuleId(watchedOffer.id), kind: "exact-flight", status: "active", baselinePriceCzk: 2100, createdAt: "2026-11-20T10:00:00.000Z", source: { type: "favourite-migration" } });
    expect(once.rules[0].criteria.passengers).toBe(2);
    expect(once.offerHistory[watchedOffer.id]).toEqual([{ at: "2026-11-20T10:00:00.000Z", priceCzk: 2100 }]);
    expect(once.migrations.favouritesWatch).toBe(NOW.toISOString());
    // Idempotent: marker and deterministic ids.
    expect(migrateFavouriteWatches(once, favourites, LATER)).toBe(once);
    const withoutMarker = migrateFavouriteWatches({ ...once, migrations: {} }, favourites, LATER);
    expect(withoutMarker.rules).toHaveLength(1);
    // Favourites are never modified.
    expect(favourites).toEqual(copy);
  });

  it("keeps the user's later decisions (a deleted migrated rule is not recreated)", () => {
    const once = migrateFavouriteWatches(EMPTY_WATCH_STATE, favourites, NOW);
    const deleted = removeRule(once, once.rules[0].id);
    expect(migrateFavouriteWatches(deleted, favourites, LATER).rules).toHaveLength(0);
  });

  it("the migrated rule raises a drop against the price at save", () => {
    const once = migrateFavouriteWatches(EMPTY_WATCH_STATE, favourites, NOW);
    const result = runWatchCheck({ state: once, offers: [watchedOffer], now: NOW });
    expect(result.newEvents.map((e) => [e.kind, e.previousPriceCzk, e.priceCzk])).toEqual([["price-drop", 2100, 1800]]);
  });

  it("does not touch other stored data", () => {
    const existing = addRule(EMPTY_WATCH_STATE, flexible("opportunity", { targetPriceCzk: 1000 }), NOW).state;
    const migrated = migrateFavouriteWatches({ ...existing, ruleHistory: { x: [{ at: "a", priceCzk: 1 }] } }, favourites, NOW);
    expect(migrated.rules.map((r) => r.kind)).toEqual(["opportunity", "exact-flight"]);
    expect(migrated.ruleHistory).toEqual({ x: [{ at: "a", priceCzk: 1 }] });
  });
});

describe("rule from the effective search request", () => {
  const defaults = searchDefaults({ ...DEFAULT_PREFERENCES, defaultOrigins: ["PRG"], adults: 3, preferDirect: true });
  const input = (wish: string, extra: object = {}) => ({ wish, origins: defaults.origins, adults: defaults.adults, baggage: defaults.baggage, avoidEarlyFlights: defaults.avoidEarlyFlights, weekendOnly: false, destinationMode: "any" as const, intent: "value" as const, ...extra });

  it("explicit wish values override preferences", () => {
    const request = buildSearchRequest(input("k moři v lednu na 5 nocí do 3 000 Kč z Brna"));
    const draft = draftFromSearchRequest(request);
    expect(draft.kind).toBe("holiday");
    expect(draft.criteria.origins).toEqual(["BRQ"]);
    expect(draft.criteria.travelTypes).toEqual(["sea"]);
    expect(draft.criteria.targetPriceCzk).toBe(3000);
    expect(draft.criteria.budgetKind).toBe("flight");
    expect([draft.criteria.minNights, draft.criteria.maxNights]).toEqual([5, 5]);
    // A whole calendar month of departures is the same as "V konkrétním měsíci".
    expect(draft.criteria.dates).toEqual({ mode: "month", month: request.dateFrom!.slice(0, 7) });
    expect(draft.criteria.passengers).toBe(3);
  });

  it("keeps overrides and cleared constraints of the search", () => {
    const request = buildSearchRequest(input("do Barcelony v březnu do 2 500 Kč", { overrides: { directOnly: true, budgetType: "total" }, cleared: ["dates"] }));
    const draft = draftFromSearchRequest(request);
    expect(draft.kind).toBe("destination");
    expect(draft.criteria.destinations?.[0].codes).toContain("BCN");
    expect(draft.criteria.dates).toEqual({ mode: "any" });
    expect(draft.criteria.directOnly).toBe(true);
    // "Celý výlet do 2 500 Kč" stays a whole-trip limit.
    expect([draft.criteria.targetPriceCzk, draft.criteria.maxTripCzk]).toEqual([undefined, 2500]);
    expect(draft.criteria.origins).toEqual(["PRG"]);
  });

  it("a world-region search keeps its region (never wider)", () => {
    const request = buildSearchRequest(input("k moři v Asii v únoru"));
    expect(request.exploreScope).not.toBe("europe");
    expect(draftFromSearchRequest({ ...request, exploreScope: "asia" }).criteria.scope).toBe("asia");
    expect(draftFromSearchRequest({ ...request, exploreScope: "caribbean" }).criteria.scope).toBe("caribbean");
    expect(draftFromSearchRequest({ ...request, exploreScope: "exotic" }).criteria.scope).toBe("long-haul");
    expect(draftFromSearchRequest({ ...request, exploreScope: "europe" }).criteria.scope).toBe("europe");
  });

  it("uses the client-side whole-trip limit when the budget was cleared", () => {
    const request = buildSearchRequest(input("kamkoli", { cleared: ["budget"] }));
    const draft = draftFromSearchRequest(request, { totalMaxCzk: 12000 });
    expect(draft.kind).toBe("opportunity");
    expect([draft.criteria.targetPriceCzk, draft.criteria.maxTripCzk]).toEqual([undefined, 12000]);
  });

  it("a rule created from a search matches offers the search would accept", () => {
    const request = buildSearchRequest(input("do Barcelony do 2 500 Kč", { cleared: ["dates"] }));
    const rule = createRule(draftFromSearchRequest(request), NOW);
    const cheap = offer({ priceCzk: 2400 });
    expect(rule.criteria.minNights! <= cheap.nights && cheap.nights <= rule.criteria.maxNights!).toBe(true);
    const match = matchRule(rule, [cheap, offer({ priceCzk: 2600 })], NOW);
    expect(match.kind === "flexible" && match.matches.map((m) => m.id)).toEqual([cheap.id]);
  });
});

describe("saved search → rule", () => {
  it("parses the wish with preferences as defaults and keeps the saved search title", () => {
    const draft = draftFromSavedSearch({ id: "s1", wish: "k moři v lednu do 4 000 Kč", title: "Leden · moře" }, { ...DEFAULT_PREFERENCES, defaultOrigins: ["OSR"], preferDirect: true });
    expect(draft).toMatchObject({ kind: "holiday", title: "Leden · moře", source: { type: "saved-search", ref: "s1" } });
    expect(draft.criteria).toMatchObject({ origins: ["OSR"], travelTypes: ["sea"], targetPriceCzk: 4000, directOnly: true });
  });
});

describe("per-person price semantics", () => {
  it("prices stay per person whatever the number of passengers", () => {
    const o = offer({ priceCzk: 1400, totalTripEstimateCzk: 6000 });
    const state = stateWith(flexible("opportunity", { targetPriceCzk: 1500, passengers: 4 }));
    const result = runWatchCheck({ state, offers: [o], now: NOW });
    expect(result.newEvents.map((e) => e.priceCzk)).toEqual([1400]);
    const total = stateWith(flexible("opportunity", { targetPriceCzk: 6000, budgetKind: "total", passengers: 4 }));
    expect(runWatchCheck({ state: total, offers: [o], now: NOW }).newEvents.map((e) => e.priceCzk)).toEqual([6000]);
  });

  it("drafts from an offer use the per-person catalogue price", () => {
    const o = offer({ priceCzk: 2340 });
    expect(destinationDraft(o, prefs).criteria.targetPriceCzk).toBe(2400);
    expect(createRule(exactFlightDraft(o, prefs), NOW).baselinePriceCzk).toBe(2340);
  });
});

describe("zero network", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("the engine runs without fetch", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("network not allowed");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const state = stateWith(flexible("opportunity", { targetPriceCzk: 1500 }), exactFlightDraft(offer(), prefs));
    runWatchCheck({ state, offers: [offer({ priceCzk: 900 })], now: NOW });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("engine modules do not reference fetch or network APIs", () => {
    for (const file of ["model.ts", "criteria.ts", "matching.ts", "migration.ts", "drafts.ts", "state.ts", "scope.ts", "describe.ts", "repository.ts"]) {
      const source = readFileSync(join(__dirname, "..", file), "utf8");
      expect(source, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|from\s+["'][^"']*(serpapi|adapters|searchService|repository"|providers)/i);
    }
  });
});

describe("stored state migration", () => {
  it("repairs missing fields and rejects unknown data", () => {
    expect(migrateWatchState(null)).toBeUndefined();
    expect(migrateWatchState({ version: 2 })).toBeUndefined();
    const repaired = migrateWatchState({ version: 1, rules: [{ id: "x", title: "t", kind: "opportunity", status: "active", criteria: { origins: [], dates: { mode: "any" } } }, { broken: true }] });
    expect(repaired?.rules).toHaveLength(1);
    expect(repaired?.rules[0].criteria.priceDrop).toEqual({ percent: 10, minCzk: 200 });
    expect(repaired?.events).toEqual([]);
  });
});
