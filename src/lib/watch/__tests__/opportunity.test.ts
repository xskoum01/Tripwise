import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { FlightSegment } from "@/lib/search/types";
import { resolveDestinationText, searchDestinations } from "../destinations";
import { evaluate } from "../criteria";
import { blankDraft, draftFromSearchRequest, exactFlightDraft } from "../drafts";
import { MIN_HISTORY_OBSERVATIONS, matchRule, runWatchCheck } from "../matching";
import { createRule, defaultCriteria, destinationsOf, EMPTY_WATCH_STATE, isPast, migrateWatchState, type WatchCriteria, type WatchRuleDraft, type WatchState } from "../model";
import { autoName, draftFromForm, evaluateForm, formFromDraft, kindOf, monthOptions, summaryText, type OpportunityForm } from "../opportunity";
import { createMemoryWatchRepository } from "../repository";
import { addRule, editRule, setRuleStatus } from "../state";

const NOW = new Date("2026-12-04T10:00:00Z");
const LATER = new Date("2026-12-04T16:00:00Z");
const NEXT_DAY = new Date("2026-12-05T10:00:00Z");

// ── Fixtures (deterministic, no network) ─────────────────────────────────────

const seg = (origin: string, destination: string, dep: string, arr: string, flightNumber: string): FlightSegment => ({ origin, destination, departureDateTime: dep, arrivalDateTime: arr, flightNumber });

let seq = 0;
function offer(patch: Partial<Omit<CatalogueOffer, "flight">> & { flight?: Partial<CatalogueOffer["flight"]> } = {}): CatalogueOffer {
  seq += 1;
  const departDate = patch.departDate ?? "2027-01-22";
  const returnDate = patch.returnDate ?? "2027-01-26";
  const origin = patch.origin ?? "PRG";
  const code = patch.destinationCode ?? "BCN";
  const { flight, ...rest } = patch;
  return {
    id: `${origin}-${code}-${departDate}-${returnDate}-${seq}`,
    origin,
    originCity: "Praha",
    destinationCode: code,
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
      outbound: [seg(origin, code, `${departDate}T08:00`, `${departDate}T10:20`, "FR1")],
      inbound: [seg(code, origin, `${returnDate}T11:00`, `${returnDate}T13:20`, "FR2")],
      departureTime: "08:00",
      returnTime: "11:00",
      completeness: "complete",
      ...flight,
    },
    source: { provider: "serpapi-flights", sourceName: "Google Flights", sourceConfidence: "cached", availabilityStatus: "indicative", priceStatus: "cached", url: "https://example.test", linkType: "search", warnings: [] },
    discoveredVia: ["scan"],
    firstSeenAt: "2026-12-04T08:00:00Z",
    lastCheckedAt: "2026-12-04T08:00:00Z",
    expiresAt: "2026-12-09T08:00:00Z",
    priceHistory: [{ at: "2026-12-04T08:00:00Z", priceCzk: patch.priceCzk ?? 2000, source: "scan" }],
    ...rest,
  };
}

/** The same itinerary (same id) re-observed later at another price. */
const reobserved = (o: CatalogueOffer, priceCzk: number, at = "2026-12-04T15:00:00Z"): CatalogueOffer => ({ ...o, priceCzk, lastCheckedAt: at });

const bangkok = (patch: Partial<CatalogueOffer> = {}) =>
  offer({ origin: "VIE", destinationCode: "BKK", city: "Bangkok", country: "Thajsko", categories: ["city"], nights: 14, departDate: "2027-02-01", returnDate: "2027-02-15", priceCzk: 14500, weather: { maxTempC: 33, confidence: "climate" }, ...patch });
const colombo = (patch: Partial<CatalogueOffer> = {}) =>
  offer({ origin: "VIE", destinationCode: "CMB", city: "Kolombo", country: "Srí Lanka", categories: ["sea"], nights: 14, departDate: "2027-02-01", returnDate: "2027-02-15", priceCzk: 11500, weather: { maxTempC: 31, confidence: "climate" }, ...patch });
const rome = (patch: Partial<CatalogueOffer> = {}) => offer({ destinationCode: "FCO", city: "Řím", country: "Itálie", categories: ["city"], ...patch });

/** Czech number formatting uses a non-breaking space ("2 000 Kč"). */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

const PREFS = { defaultOrigins: ["PRG" as const, "VIE" as const], adults: 2, preferDirect: false };
const blankForm = (): OpportunityForm => formFromDraft(blankDraft(PREFS), NOW);
const form = (patch: Partial<OpportunityForm>): OpportunityForm => ({ ...blankForm(), ...patch });
const criteriaOf = (patch: Partial<OpportunityForm>): WatchCriteria => {
  const result = evaluateForm(form(patch), NOW);
  expect(result.errors).toEqual({});
  return result.criteria;
};
const flexibleDraft = (criteria: Partial<WatchCriteria>, title = "Test"): WatchRuleDraft => {
  const c = defaultCriteria(criteria);
  return { kind: kindOf(c), title, criteria: c };
};
const stateWith = (...drafts: WatchRuleDraft[]): WatchState => drafts.reduce((state, draft) => addRule(state, draft, NOW).state, EMPTY_WATCH_STATE);
const matched = (criteria: WatchCriteria, offers: CatalogueOffer[], now = NOW) => {
  const m = matchRule(createRule({ kind: kindOf(criteria), title: "t", criteria }, NOW), offers, now);
  return m.kind === "flexible" ? m.matches.map((o) => o.id) : [];
};
const uncertainOf = (criteria: WatchCriteria, offers: CatalogueOffer[]) => {
  const m = matchRule(createRule({ kind: kindOf(criteria), title: "t", criteria }, NOW), offers, NOW);
  return m.kind === "flexible" ? m.uncertain.map((u) => u.offer.id) : [];
};

// ── Configuration ────────────────────────────────────────────────────────────

describe("form defaults", () => {
  it("starts from the preferred airports (not all), the next 3 months, at least 2 nights, no price", () => {
    const f = blankForm();
    expect(f.origins).toEqual(["PRG", "VIE"]);
    expect([f.period, f.minNights, f.maxNights, f.maxPrice, f.destinations, f.types, f.scope]).toEqual(["rolling", "2", "", "", [], [], "world"]);
    const result = evaluateForm(f, NOW);
    expect(result.valid).toBe(true);
    expect(result.criteria.targetPriceCzk).toBeUndefined();
    expect(result.criteria.dates).toEqual({ mode: "rolling", months: 3 });
  });

  it("requires at least one departure airport", () => {
    expect(evaluateForm(form({ origins: [] }), NOW).errors.origins).toMatch(/aspoň jedno letiště/);
  });

  it("each watch keeps its own airports: changing preferences later does not touch it", () => {
    const state = stateWith(draftFromForm(form({ origins: ["PED"] }), NOW).draft!);
    expect(state.rules[0].criteria.origins).toEqual(["PED"]);
    expect(formFromDraft(blankDraft({ ...PREFS, defaultOrigins: ["BRQ"] }), NOW).origins).toEqual(["BRQ"]);
    expect(state.rules[0].criteria.origins).toEqual(["PED"]);
  });
});

describe("destinations", () => {
  it("empty means any destination", () => {
    const c = criteriaOf({});
    expect(destinationsOf(c)).toEqual([]);
    expect(matched(c, [offer(), rome()]).length).toBe(2);
  });

  it("multiple destinations match any of them (OR)", () => {
    const c = criteriaOf({ destinations: [resolveDestinationText("Barcelona")!, resolveDestinationText("Řím")!] });
    const lisbon = offer({ destinationCode: "LIS", city: "Lisabon", country: "Portugalsko" });
    const b = offer();
    const r = rome();
    expect(matched(c, [b, r, lisbon])).toEqual(expect.arrayContaining([b.id, r.id]));
    expect(matched(c, [lisbon])).toEqual([]);
  });

  it("resolves cities, countries, airport codes and declined forms; unknown text is not guessed", () => {
    expect(resolveDestinationText("Barcelona")).toMatchObject({ label: "Barcelona", city: "Barcelona", codes: expect.arrayContaining(["BCN"]) });
    expect(resolveDestinationText("Srí Lanka")).toEqual({ label: "Srí Lanka", country: "Srí Lanka" });
    expect(resolveDestinationText("bcn")).toMatchObject({ codes: ["BCN"] });
    expect(resolveDestinationText("bcn")?.city).toBeUndefined();
    expect(resolveDestinationText("do Barcelony")).toMatchObject({ label: "Barcelona" });
    expect(resolveDestinationText("Qwertzland")).toBeUndefined();
    expect(searchDestinations("barc").map((o) => o.label)).toContain("Barcelona");
    expect(searchDestinations("ital").map((o) => o.label)).toContain("Itálie");
  });

  it("a country matches every airport of that country; an IATA code only that airport", () => {
    const italy = criteriaOf({ destinations: [resolveDestinationText("Itálie")!] });
    const r = rome();
    const naples = offer({ destinationCode: "NAP", city: "Neapol", country: "Itálie" });
    expect(matched(italy, [r, naples, offer()])).toEqual([r.id, naples.id]);
    const ciampino = rome({ destinationCode: "CIA" });
    const fco = criteriaOf({ destinations: [resolveDestinationText("FCO")!] });
    expect(matched(fco, [r, ciampino])).toEqual([r.id]);
  });
});

describe("region", () => {
  it("Sri Lanka + Evropa is a contradiction with a clear message; Asie or Mimo Evropu are fine", () => {
    const sriLanka = resolveDestinationText("Srí Lanka")!;
    const europe = evaluateForm(form({ destinations: [sriLanka], scope: "europe" }), NOW);
    expect(europe.valid).toBe(false);
    expect(europe.errors.scope).toMatch(/Srí Lanka neleží v oblasti Evropa/);
    expect(europe.conflicts).toEqual([sriLanka]);
    expect(evaluateForm(form({ destinations: [sriLanka], scope: "asia" }), NOW).valid).toBe(true);
    expect(evaluateForm(form({ destinations: [sriLanka], scope: "exotic" }), NOW).valid).toBe(true);
    expect(evaluateForm(form({ destinations: [resolveDestinationText("Barcelona")!], scope: "europe" }), NOW).valid).toBe(true);
  });

  it("world includes everything; Evropa excludes long-haul; continents follow the discovery regions", () => {
    const b = offer();
    const bkk = bangkok();
    const cmb = colombo();
    const cun = offer({ destinationCode: "CUN", city: "Cancún", country: "Mexiko", nights: 10, departDate: "2027-02-01", returnDate: "2027-02-11" });
    const mru = offer({ destinationCode: "MRU", city: "Mauricius", country: "Mauricius", nights: 10, departDate: "2027-02-01", returnDate: "2027-02-11" });
    const all = [b, bkk, cmb, cun, mru];
    const scoped = (scope: WatchCriteria["scope"]) => matched(criteriaOf({ scope, minNights: "" }), all);
    expect(scoped("world")).toHaveLength(5);
    expect(scoped("europe")).toEqual([b.id]);
    expect(scoped("exotic")).toEqual(expect.arrayContaining([bkk.id, cmb.id, cun.id, mru.id]));
    expect(scoped("asia")).toEqual(expect.arrayContaining([bkk.id, cmb.id]));
    expect(scoped("asia")).toHaveLength(2);
    expect(scoped("africa")).toEqual([mru.id]);
    expect(scoped("north-america")).toEqual([cun.id]);
  });

  it("an unknown region never passes a regional scope (uncertain)", () => {
    const unknown = offer({ destinationCode: "XXX", city: "Neznámo", country: "Atlantida" });
    const c = criteriaOf({ scope: "europe" });
    expect(matched(c, [unknown])).toEqual([]);
    expect(uncertainOf(c, [unknown])).toEqual([unknown.id]);
  });
});

describe("travel types (OR) and other criteria (AND)", () => {
  it("several types match any of them", () => {
    const sea = offer({ categories: ["sea"], weather: { maxTempC: 15, confidence: "climate" } });
    const warmCity = rome({ weather: { maxTempC: 22, confidence: "climate" } });
    const coldCity = rome({ weather: { maxTempC: 8, confidence: "climate" } });
    const c = criteriaOf({ types: ["sea", "warm"] });
    expect(matched(c, [sea, warmCity, coldCity])).toEqual([sea.id, warmCity.id]);
  });

  it("weekend = 1–3 nights over a Friday or Saturday night", () => {
    const friSun = offer({ departDate: "2027-01-22", returnDate: "2027-01-24", nights: 2 }); // Fri–Sun
    const monWed = offer({ departDate: "2027-01-25", returnDate: "2027-01-27", nights: 2 }); // Mon–Wed
    const week = offer({ departDate: "2027-01-22", returnDate: "2027-01-29", nights: 7 });
    expect(matched(criteriaOf({ types: ["weekend"] }), [friSun, monWed, week])).toEqual([friSun.id]);
  });

  it("weekend only with at least 5 nights is a contradiction", () => {
    expect(evaluateForm(form({ types: ["weekend"], minNights: "5" }), NOW).errors.types).toMatch(/Víkendy/);
    expect(evaluateForm(form({ types: ["weekend", "sea"], minNights: "5" }), NOW).valid).toBe(true);
  });

  it("independent criteria are AND: Barcelona in June does not match Barcelona in May or Rome in June", () => {
    const c = criteriaOf({ destinations: [resolveDestinationText("Barcelona")!], period: "month", month: "2027-06" });
    const june = offer({ departDate: "2027-06-10", returnDate: "2027-06-14" });
    const may = offer({ departDate: "2027-05-10", returnDate: "2027-05-14" });
    const romeJune = rome({ departDate: "2027-06-10", returnDate: "2027-06-14" });
    expect(matched(c, [june, may, romeJune])).toEqual([june.id]);
  });

  it("departure airports are OR", () => {
    const c = criteriaOf({ origins: ["PED", "BRQ"], minNights: "" });
    const ped = offer({ origin: "PED" });
    const brq = offer({ origin: "BRQ" });
    expect(matched(c, [ped, brq, offer()])).toEqual([ped.id, brq.id]);
  });
});

describe("period", () => {
  it("month options are dynamic months with years within the horizon", () => {
    const months = monthOptions(NOW);
    expect(months[0]).toEqual({ value: "2026-12", label: "Prosinec 2026" });
    expect(months).toHaveLength(12);
    expect(months[11].value).toBe("2027-11");
    expect(evaluateForm(form({ period: "month", month: "2026-10" }), NOW).errors.period).toMatch(/za námi/);
  });

  it("a custom range: the whole trip fits between earliest departure and latest return", () => {
    const c = criteriaOf({ period: "range", from: "2027-06-01", to: "2027-06-30" });
    expect(c.dates).toEqual({ mode: "range", from: "2027-06-01", to: "2027-06-30" });
    const inside = offer({ departDate: "2027-06-20", returnDate: "2027-06-25" });
    const spillsOver = offer({ departDate: "2027-06-28", returnDate: "2027-07-03" });
    expect(matched(c, [inside, spillsOver])).toEqual([inside.id]);
  });

  it("validates the range", () => {
    expect(evaluateForm(form({ period: "range", from: "2027-06-10", to: "2027-06-01" }), NOW).errors.period).toMatch(/později/);
    expect(evaluateForm(form({ period: "range", from: "2026-11-01", to: "2026-12-20" }), NOW).errors.period).toMatch(/minulosti/);
    expect(evaluateForm(form({ period: "range", from: "2027-01-01", to: "2028-06-01" }), NOW).errors.period).toMatch(/nejvýš/);
    expect(evaluateForm(form({ period: "range", from: "2027-06-01", to: "2027-06-04", minNights: "7" }), NOW).errors.period).toMatch(/nevejde/);
    expect(evaluateForm(form({ period: "range", from: "", to: "" }), NOW).errors.period).toBeDefined();
  });

  it("rolling 3 months is recomputed at each evaluation and the whole trip must fit", () => {
    const c = criteriaOf({ period: "rolling" });
    const early = offer({ departDate: "2027-02-28", returnDate: "2027-03-03", expiresAt: "2026-12-20T00:00:00Z" });
    const late = offer({ departDate: "2027-03-02", returnDate: "2027-03-08", expiresAt: "2026-12-20T00:00:00Z" });
    expect(matched(c, [early, late], NOW)).toEqual([early.id]);
    // Five days later the window has moved: the later trip fits too.
    expect(matched(c, [early, late], new Date("2026-12-09T10:00:00Z"))).toEqual([early.id, late.id]);
  });

  it("long-term: no date restriction, never expires, evaluates current future offers only", () => {
    const c = criteriaOf({ period: "long-term" });
    expect(c.dates).toEqual({ mode: "any" });
    const far = offer({ departDate: "2027-09-10", returnDate: "2027-09-14" });
    const past = offer({ departDate: "2026-12-01", returnDate: "2026-12-05", expiresAt: "2026-12-09T00:00:00Z" });
    expect(matched(c, [far, past])).toEqual([far.id]);
    expect(isPast(createRule(flexibleDraft(c), NOW), new Date("2030-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("nights", () => {
  it("either bound may be empty; equal = exact; min ≤ max; positive whole numbers", () => {
    expect(criteriaOf({ minNights: "", maxNights: "7" })).toMatchObject({ minNights: undefined, maxNights: 7 });
    expect(criteriaOf({ minNights: "4", maxNights: "4" })).toMatchObject({ minNights: 4, maxNights: 4 });
    expect(evaluateForm(form({ minNights: "8", maxNights: "5" }), NOW).errors.nights).toMatch(/Nejméně/);
    expect(evaluateForm(form({ minNights: "0" }), NOW).errors.nights).toBeDefined();
    expect(evaluateForm(form({ minNights: "2.5" }), NOW).errors.nights).toBeDefined();
  });

  it("no hidden maximum: a 21-night long-haul trip matches without a max", () => {
    const long = bangkok({ nights: 21, departDate: "2027-01-05", returnDate: "2027-01-26" });
    expect(matched(criteriaOf({ origins: ["VIE"] }), [long])).toEqual([long.id]);
  });
});

describe("price", () => {
  it("is optional; a target is a strict per-person flight ceiling", () => {
    expect(criteriaOf({}).targetPriceCzk).toBeUndefined();
    const c = criteriaOf({ maxPrice: "12 000", origins: ["VIE"], minNights: "" });
    expect(c.targetPriceCzk).toBe(12000);
    expect(matched(c, [colombo({ priceCzk: 11500 }), colombo({ priceCzk: 12100 })])).toHaveLength(1);
    expect(evaluateForm(form({ maxPrice: "levně" }), NOW).errors.maxPrice).toBeDefined();
    expect(evaluateForm(form({ maxPrice: "-5" }), NOW).errors.maxPrice).toBeDefined();
  });

  it("the whole-trip budget is strict and an unknown estimate never passes", () => {
    const c = criteriaOf({ maxTrip: "10000" });
    const known = offer({ totalTripEstimateCzk: 9000 });
    const tooMuch = offer({ totalTripEstimateCzk: 12000 });
    const unknown = offer({ totalTripEstimateCzk: undefined });
    expect(matched(c, [known, tooMuch, unknown])).toEqual([known.id]);
    expect(uncertainOf(c, [unknown])).toEqual([unknown.id]);
  });

  it("prices stay per person whatever the number of passengers", () => {
    const c = criteriaOf({ maxPrice: "2500", passengers: "4" });
    expect(c.passengers).toBe(4);
    expect(matched(c, [offer({ priceCzk: 2400 })])).toHaveLength(1);
  });
});

describe("generated and custom names", () => {
  const name = (patch: Partial<OpportunityForm>) => plain(autoName(criteriaOf(patch)));
  it("builds Czech names from the criteria", () => {
    expect(name({ destinations: [resolveDestinationText("Barcelona")!], period: "month", month: "2027-06" })).toBe("Barcelona v červnu");
    expect(name({ origins: ["PED"], maxPrice: "2000" })).toBe("Levné lety z Pardubic do 2 000 Kč");
    expect(name({ origins: ["PED"] })).toBe("Levné lety z Pardubic");
    expect(name({ types: ["sea"], period: "range", from: "2027-06-15", to: "2027-08-31" })).toBe("Letní dovolená u moře");
    expect(name({ destinations: [resolveDestinationText("Srí Lanka")!], maxPrice: "12000" })).toBe("Srí Lanka do 12 000 Kč");
    expect(name({ scope: "exotic", maxPrice: "15000" })).toBe("Exotika do 15 000 Kč");
    expect(name({ types: ["weekend"], scope: "europe" })).toBe("Levné eurovíkendy");
    expect(name({ types: ["warm"], period: "range", from: "2026-12-10", to: "2027-02-28" })).toBe("Za teplem v zimě");
    expect(name({ period: "long-term" })).toBe("Výhodné cestovní příležitosti");
  });

  it("the generated name follows the criteria; a typed name is never replaced", () => {
    const auto = draftFromForm(form({ origins: ["PED"] }), NOW).draft!;
    expect([plain(auto.title), auto.titleAuto]).toEqual(["Levné lety z Pardubic", true]);
    const typed = draftFromForm(form({ origins: ["PED"], name: "Moje Pardubice", nameTouched: true }), NOW).draft!;
    expect([typed.title, typed.titleAuto]).toEqual(["Moje Pardubice", false]);
    // Editing later: the typed name stays even when criteria change.
    const reopened = formFromDraft(typed, NOW);
    expect(reopened.nameTouched).toBe(true);
    expect(draftFromForm({ ...reopened, origins: ["BRQ"] }, NOW).draft!.title).toBe("Moje Pardubice");
    // An auto-named rule gets a new name when its criteria change.
    expect(draftFromForm({ ...formFromDraft(auto, NOW), origins: ["BRQ"] }, NOW).draft!.title).toBe("Levné lety z Brna");
  });

  it("legacy rules (no titleAuto flag) keep their title", () => {
    const legacy: WatchRuleDraft = { kind: "holiday", title: "Moje stará dovolená", criteria: defaultCriteria({ holidayType: "sea", origins: ["PRG"] }) };
    expect(formFromDraft(legacy, NOW)).toMatchObject({ name: "Moje stará dovolená", nameTouched: true });
  });
});

describe("summary", () => {
  it("describes only what was restricted", () => {
    const c = criteriaOf({ origins: ["PRG", "VIE"], types: ["sea"], period: "month", month: "2027-06", minNights: "5", maxNights: "10", maxPrice: "3000" });
    expect(plain(summaryText(c))).toBe("Hlídáme letenky z Prahy a Vídně k moři s odletem během června 2027, na 5–10 nocí, do 3 000 Kč za osobu.");
    const minimal = criteriaOf({ origins: ["PED"], minNights: "", period: "long-term" });
    expect(summaryText(minimal)).toBe("Hlídáme letenky z Pardubic dlouhodobě, bez omezení termínu.");
  });

  it("invalid fields are left out of the summary", () => {
    const result = evaluateForm(form({ minNights: "9", maxNights: "3" }), NOW);
    expect(summaryText(result.criteria)).not.toMatch(/nocí/);
  });
});

// ── Notifications ────────────────────────────────────────────────────────────

describe("notifications of flexible watches", () => {
  it("without a target, new offers raise nothing (no alert on every new offer)", () => {
    const state = stateWith(flexibleDraft({ origins: ["PRG"] }));
    const first = runWatchCheck({ state, offers: [offer(), rome(), offer({ departDate: "2027-02-05", returnDate: "2027-02-08" })], now: NOW });
    expect(first.newEvents).toEqual([]);
    const second = runWatchCheck({ state: first.state, offers: [offer({ priceCzk: 1950 }), rome({ priceCzk: 1800 })], now: LATER });
    expect(second.newEvents).toEqual([]);
  });

  it("with a target, each new offer within it is alerted once (one per destination)", () => {
    const state = stateWith(flexibleDraft({ origins: ["PRG"], targetPriceCzk: 2500 }));
    const a = offer();
    const aOther = offer({ departDate: "2027-02-05", returnDate: "2027-02-08", priceCzk: 2100 });
    const r = rome({ priceCzk: 1500 });
    const first = runWatchCheck({ state, offers: [a, aOther, r], now: NOW });
    expect(first.newEvents.map((e) => [e.kind, e.offer?.city])).toEqual([
      ["new-match", "Řím"],
      ["new-match", "Barcelona"],
    ]);
    expect(runWatchCheck({ state: first.state, offers: [a, aOther, r], now: LATER }).newEvents).toEqual([]);
  });

  it("a meaningful decrease of the SAME itinerary is a price drop", () => {
    const o = offer({ priceCzk: 2400 });
    const first = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [o], now: NOW });
    const second = runWatchCheck({ state: first.state, offers: [reobserved(o, 2000)], now: LATER });
    expect(second.newEvents.map((e) => [e.kind, e.previousPriceCzk, e.priceCzk, e.offer?.offerId])).toEqual([["price-drop", 2400, 2000, o.id]]);
  });

  it("a cheaper DIFFERENT itinerary is never called a price drop", () => {
    const first = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [offer({ priceCzk: 2400 })], now: NOW });
    const other = offer({ departDate: "2027-02-05", returnDate: "2027-02-09", priceCzk: 1500 });
    const second = runWatchCheck({ state: first.state, offers: [other], now: LATER });
    expect(second.newEvents.filter((e) => e.kind === "price-drop")).toEqual([]);
  });

  it("no duplicates: a reload or an unchanged offer raises nothing", () => {
    const o = offer({ priceCzk: 2400 });
    const first = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [o], now: NOW });
    const second = runWatchCheck({ state: first.state, offers: [reobserved(o, 2000)], now: LATER });
    expect(second.newEvents).toHaveLength(1);
    // Reload of the same data, later re-check at the same price.
    expect(runWatchCheck({ state: second.state, offers: [reobserved(o, 2000)], now: LATER }).newEvents).toEqual([]);
    expect(runWatchCheck({ state: second.state, offers: [reobserved(o, 2000, "2026-12-05T08:00:00Z")], now: NEXT_DAY }).newEvents).toEqual([]);
  });

  it("no false discounts: a price that rose and fell back is not a drop; a different price without a new observation is not evidence", () => {
    const o = offer({ priceCzk: 2000 });
    let state = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [o], now: NOW }).state;
    state = runWatchCheck({ state, offers: [reobserved(o, 2600, "2026-12-04T12:00:00Z")], now: LATER }).state;
    const back = runWatchCheck({ state, offers: [reobserved(o, 2000, "2026-12-05T08:00:00Z")], now: NEXT_DAY });
    expect(back.newEvents).toEqual([]);
    // Same lastCheckedAt as stored = no new observation, even if the number differs.
    const stale = runWatchCheck({ state: runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [o], now: NOW }).state, offers: [{ ...o, priceCzk: 1500 }], now: LATER });
    expect(stale.newEvents).toEqual([]);
  });

  it(`a new lowest price of a destination needs ≥ ${MIN_HISTORY_OBSERVATIONS} earlier observations`, () => {
    const dates = ["2027-01-08", "2027-01-15", "2027-01-29"];
    const history = dates.map((d) => offer({ departDate: d, returnDate: d.replace(/\d\d$/, (x) => String(Number(x) + 4).padStart(2, "0")), priceCzk: 2400 }));
    const cheap = offer({ departDate: "2027-02-05", returnDate: "2027-02-09", priceCzk: 1700 });
    // Only two earlier observations: not enough history, nothing is called a deal.
    const few = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: history.slice(0, 2), now: NOW });
    expect(runWatchCheck({ state: few.state, offers: [cheap], now: LATER }).newEvents).toEqual([]);
    const enough = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: history, now: NOW });
    const low = runWatchCheck({ state: enough.state, offers: [cheap], now: LATER }).newEvents;
    expect(low.map((e) => [e.kind, e.previousPriceCzk, e.priceCzk, e.evidence?.observations])).toEqual([["new-low", 2400, 1700, 3]]);
    // Not meaningfully lower → nothing.
    const slightly = offer({ departDate: "2027-02-12", returnDate: "2027-02-16", priceCzk: 2300 });
    expect(runWatchCheck({ state: enough.state, offers: [slightly], now: LATER }).newEvents).toEqual([]);
  });

  it("a better connection on a route and dates seen before, at a comparable price", () => {
    const stop = offer({
      priceCzk: 2000,
      flight: {
        direct: false,
        outbound: [seg("PRG", "MUC", "2027-01-22T07:00", "2027-01-22T08:00", "LH1"), seg("MUC", "BCN", "2027-01-22T10:00", "2027-01-22T12:00", "LH2")],
        inbound: [seg("BCN", "MUC", "2027-01-26T13:00", "2027-01-26T15:00", "LH3"), seg("MUC", "PRG", "2027-01-26T16:00", "2027-01-26T17:00", "LH4")],
      },
    });
    const first = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [stop], now: NOW });
    const direct = offer({ priceCzk: 2080 });
    const events = runWatchCheck({ state: first.state, offers: [stop, direct], now: LATER }).newEvents;
    expect(events.map((e) => [e.kind, e.offer?.offerId])).toEqual([["better-connection", direct.id]]);
  });

  it("caps alerts per check", () => {
    const cities = ["A", "B", "C", "D", "E", "F", "G"].map((c, i) => offer({ destinationCode: `X${c}${c}`, city: `Město ${c}`, country: "Itálie", priceCzk: 1000 + i }));
    const events = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"], targetPriceCzk: 5000 })), offers: cities, now: NOW }).newEvents;
    expect(events).toHaveLength(5);
  });
});

describe("notifications of exact flights", () => {
  const prefs = { defaultOrigins: ["PRG" as const], adults: 1, preferDirect: false };

  it("a user target triggers independently of the decrease threshold", () => {
    const o = offer({ priceCzk: 2000 });
    const draft = exactFlightDraft(o, prefs);
    const state = stateWith({ ...draft, criteria: { ...draft.criteria, targetPriceCzk: 1950 } });
    // 1 940 is only −3 %: not a meaningful decrease, but it reaches the target.
    const events = runWatchCheck({ state, offers: [reobserved(o, 1940)], now: LATER }).newEvents;
    expect(events.map((e) => e.kind)).toEqual(["target-reached"]);
  });

  it("default threshold: ≥ 10 % AND ≥ 200 Kč per person", () => {
    const o = offer({ priceCzk: 2000 });
    const state = stateWith(exactFlightDraft(o, prefs));
    expect(runWatchCheck({ state, offers: [reobserved(o, 1820)], now: LATER }).newEvents).toEqual([]);
    expect(runWatchCheck({ state, offers: [reobserved(o, 1800)], now: LATER }).newEvents.map((e) => e.kind)).toEqual(["price-drop"]);
  });

  it("never substitutes another itinerary: changed flights under the same id raise no drop", () => {
    const o = offer({ priceCzk: 2000 });
    const state = stateWith(exactFlightDraft(o, prefs));
    const changed = { ...reobserved(o, 1500), flight: { ...o.flight, outbound: [seg("PRG", "BCN", "2027-01-22T18:00", "2027-01-22T20:20", "W61")] } };
    const result = runWatchCheck({ state, offers: [changed], now: LATER });
    expect(result.newEvents.filter((e) => e.kind === "price-drop")).toEqual([]);
    const match = result.matches[state.rules[0].id];
    expect(match.kind === "exact" && match.availability).toBe("changed");
  });
});

// ── Matching details ─────────────────────────────────────────────────────────

describe("matching edge cases", () => {
  it("return airport: back to any selected airport; never to an unselected one", () => {
    const c = criteriaOf({ origins: ["PRG", "VIE"] });
    const toVienna = offer({ flight: { inbound: [seg("BCN", "VIE", "2027-01-26T11:00", "2027-01-26T13:20", "FR9")] } });
    const toBudapest = offer({ flight: { inbound: [seg("BCN", "BUD", "2027-01-26T11:00", "2027-01-26T13:20", "FR8")] } });
    expect(matched(c, [toVienna, toBudapest])).toEqual([toVienna.id]);
  });

  it("missing flight or weather information never passes a strict condition", () => {
    // Only the outbound leg is known: a direct outbound says nothing about the return.
    const priceOnly = offer({ flight: { completeness: "outbound-only", inbound: [] } });
    expect(uncertainOf(criteriaOf({ directOnly: true }), [priceOnly])).toEqual([priceOnly.id]);
    const noWeather = rome({ weather: undefined });
    expect(uncertainOf(criteriaOf({ types: ["warm"] }), [noWeather])).toEqual([noWeather.id]);
    expect(uncertainOf(criteriaOf({ minTemp: "20" }), [noWeather])).toEqual([noWeather.id]);
    // One known type is enough even if another one is unknown.
    const seaNoWeather = offer({ weather: undefined });
    expect(matched(criteriaOf({ types: ["sea", "warm"] }), [seaNoWeather])).toEqual([seaNoWeather.id]);
  });

  it("expired, past, mock and search-only offers never match", () => {
    const c = criteriaOf({ period: "long-term", minNights: "" });
    const expired = offer({ expiresAt: "2026-12-04T09:00:00Z" });
    const past = offer({ departDate: "2026-12-02", returnDate: "2026-12-06" });
    const mock = offer({ source: { ...offer().source, provider: "mock" } });
    const searchOnly = offer({ source: { ...offer().source, sourceConfidence: "search-only" } });
    expect(matched(c, [expired, past, mock, searchOnly])).toEqual([]);
  });
});

// ── Persistence ──────────────────────────────────────────────────────────────

describe("migration of stored watches", () => {
  const legacyState = {
    version: 1,
    rules: [
      {
        id: "w-legacy-1",
        kind: "destination",
        title: "Barcelona na jaře",
        status: "active",
        criteria: { origins: ["PRG"], destination: { label: "Barcelona", codes: ["BCN"] }, holidayType: "any", scope: "world", dates: { mode: "window", from: "2027-01-01", to: "2027-01-31" }, targetPriceCzk: 2500, budgetKind: "flight", priceDrop: { percent: 10, minCzk: 200 }, directOnly: false, passengers: 2 },
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-01T00:00:00Z",
      },
      {
        id: "w-legacy-2",
        kind: "holiday",
        title: "Moře v lednu",
        status: "paused",
        criteria: { origins: [], holidayType: "sea", scope: "exotic", dates: { mode: "any" }, targetPriceCzk: 15000, budgetKind: "total", priceDrop: { percent: 15, minCzk: 500 }, directOnly: false, passengers: 1 },
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-01T00:00:00Z",
      },
    ],
    events: [{ key: "w-legacy-1|x|new-match|-", ruleId: "w-legacy-1", kind: "new-match", priceCzk: 2300, createdAt: "2026-11-02T00:00:00Z" }],
    seenEventKeys: ["w-legacy-1|x|new-match|-"],
    offerHistory: { "some-offer": [{ at: "2026-11-02T00:00:00Z", priceCzk: 2300 }] },
    ruleHistory: { "w-legacy-1": [{ at: "2026-11-02T00:00:00Z", priceCzk: 2300 }] },
    migrations: { favouritesWatch: "2026-11-01T00:00:00Z" },
  };

  it("keeps ids, statuses, events, histories and the exact meaning of old rules", () => {
    const migrated = migrateWatchState(JSON.parse(JSON.stringify(legacyState)))!;
    expect(migrated.rules.map((r) => [r.id, r.status])).toEqual([
      ["w-legacy-1", "active"],
      ["w-legacy-2", "paused"],
    ]);
    expect(migrated.events).toHaveLength(1);
    expect(migrated.offerHistory).toEqual(legacyState.offerHistory);
    expect(migrated.ruleHistory).toEqual(legacyState.ruleHistory);
    expect(migrated.ruleObservations).toEqual({});
    const [barcelona] = migrated.rules;
    const inWindow = offer({ departDate: "2027-01-20", returnDate: "2027-02-03", nights: 14 });
    const outside = offer({ departDate: "2027-02-02", returnDate: "2027-02-05" });
    // Legacy "window" = departure in the window (return may be later): unchanged, never narrowed or widened.
    expect(matchRule(barcelona, [inWindow, outside, rome()], NOW).kind === "flexible" && (matchRule(barcelona, [inWindow, outside, rome()], NOW) as { matches: CatalogueOffer[] }).matches.map((o) => o.id)).toEqual([inWindow.id]);
  });

  it("is idempotent (repeated migration and JSON round trips change nothing)", () => {
    const once = migrateWatchState(JSON.parse(JSON.stringify(legacyState)))!;
    const twice = migrateWatchState(JSON.parse(JSON.stringify(once)))!;
    expect(twice).toEqual(once);
  });

  it("opening an old rule in the new form keeps its meaning (window, whole-trip budget, any airport)", () => {
    const migrated = migrateWatchState(JSON.parse(JSON.stringify(legacyState)))!;
    const [barcelona, sea] = migrated.rules;
    const f1 = formFromDraft(barcelona as WatchRuleDraft, NOW);
    expect([f1.period, f1.nameTouched, f1.name]).toEqual(["legacy", true, "Barcelona na jaře"]);
    expect(draftFromForm(f1, NOW, barcelona as WatchRuleDraft).draft!.criteria.dates).toEqual(barcelona.criteria.dates);
    const f2 = formFromDraft(sea as WatchRuleDraft, NOW);
    expect([f2.maxPrice, f2.maxTrip, f2.types, f2.origins.length]).toEqual(["", "15000", ["sea"], 7]);
    const saved = draftFromForm(f2, NOW, sea as WatchRuleDraft).draft!.criteria;
    const cheapTrip = colombo({ totalTripEstimateCzk: 14000 });
    const dearTrip = colombo({ totalTripEstimateCzk: 16000 });
    const legacyMatch = matched(sea.criteria, [cheapTrip, dearTrip]);
    expect(matched(saved, [cheapTrip, dearTrip])).toEqual(legacyMatch);
    expect(legacyMatch).toEqual([cheapTrip.id]);
  });

  it("a broken destination list never widens a rule to 'anywhere'", () => {
    const broken = JSON.parse(JSON.stringify(legacyState));
    broken.rules[0].criteria.destinations = [{ nope: true }];
    const migrated = migrateWatchState(broken)!;
    expect(destinationsOf(migrated.rules[0].criteria)).toEqual([{ label: "Barcelona", codes: ["BCN"] }]);
  });

  it("an unknown stored date mode is never treated as 'any date'", () => {
    const weird = JSON.parse(JSON.stringify(legacyState));
    weird.rules[0].criteria.dates = { mode: "someday" };
    const rule = migrateWatchState(weird)!.rules[0];
    const m = matchRule(rule, [offer()], NOW);
    expect(m.kind === "flexible" && m.matches).toEqual([]);
  });
});

describe("state over time", () => {
  it("price history and observations survive edits; the id stays", () => {
    const o = offer({ priceCzk: 2400 });
    let state = runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"] })), offers: [o], now: NOW }).state;
    const id = state.rules[0].id;
    state = editRule(state, id, { title: "Nový název", criteria: { ...state.rules[0].criteria, maxNights: 9 }, titleAuto: false, kind: "destination" }, LATER);
    expect(state.rules[0]).toMatchObject({ id, title: "Nový název", kind: "destination", titleAuto: false });
    expect(state.ruleHistory[id]).toHaveLength(1);
    expect(Object.keys(state.ruleObservations[id])).toEqual([o.id]);
  });

  it("an exact flight keeps its kind and target when edited", () => {
    const o = offer();
    const state = stateWith(exactFlightDraft(o, { defaultOrigins: ["PRG"], adults: 1, preferDirect: false }));
    const edited = editRule(state, state.rules[0].id, { title: "x", criteria: state.rules[0].criteria, kind: "opportunity" }, LATER);
    expect(edited.rules[0].kind).toBe("exact-flight");
  });

  it("pause and resume: paused watches are not evaluated, resumed ones are", () => {
    let state = stateWith(flexibleDraft({ origins: ["PRG"], targetPriceCzk: 3000 }));
    const id = state.rules[0].id;
    state = setRuleStatus(state, id, "paused", NOW);
    const paused = runWatchCheck({ state, offers: [offer()], now: NOW });
    expect(paused.newEvents).toEqual([]);
    expect(paused.state.rules[0].lastCheckedAt).toBeUndefined();
    state = setRuleStatus(paused.state, id, "active", LATER);
    expect(runWatchCheck({ state, offers: [offer()], now: LATER }).newEvents).toHaveLength(1);
  });

  it("survives a reload (serialised repository) unchanged", () => {
    const repo = createMemoryWatchRepository();
    repo.update((s) => addRule(s, draftFromForm(form({ types: ["sea"], maxPrice: "3000" }), NOW).draft!, NOW).state);
    repo.update((s) => runWatchCheck({ state: s, offers: [offer()], now: NOW }).state);
    const reloaded = migrateWatchState(JSON.parse(JSON.stringify(repo.read())))!;
    expect(reloaded).toEqual(repo.read());
  });

  it("fixed periods expire after they end; rolling and long-term never do", () => {
    const end = (dates: WatchCriteria["dates"], at: string) => runWatchCheck({ state: stateWith(flexibleDraft({ origins: ["PRG"], dates })), offers: [], now: new Date(at) }).state.rules[0].status;
    expect(end({ mode: "month", month: "2027-01" }, "2027-01-31T10:00:00Z")).toBe("active");
    expect(end({ mode: "month", month: "2027-01" }, "2027-02-01T10:00:00Z")).toBe("ended");
    expect(end({ mode: "range", from: "2027-01-01", to: "2027-01-20" }, "2027-01-21T10:00:00Z")).toBe("ended");
    expect(end({ mode: "rolling", months: 3 }, "2030-01-01T10:00:00Z")).toBe("active");
    expect(end({ mode: "any" }, "2030-01-01T10:00:00Z")).toBe("active");
  });
});

// ── API protection ───────────────────────────────────────────────────────────

describe("no paid requests", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("building, validating and saving the form and matching the catalogue never fetch", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("network is not allowed");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const f = form({ destinations: [resolveDestinationText("Barcelona")!], types: ["sea"], period: "month", month: "2027-06" });
    const { draft } = draftFromForm(f, NOW);
    searchDestinations("bar");
    const state = stateWith(draft!);
    runWatchCheck({ state, offers: [offer({ departDate: "2027-06-10", returnDate: "2027-06-14" })], now: NOW });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  const read = (dir: string) => readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

  it("watch modules and the form never call providers; the page only re-reads the stored catalogue", () => {
    const lib = read(join(process.cwd(), "src/lib/watch"));
    const components = read(join(process.cwd(), "src/components/watch"));
    for (const [file, source] of lib) expect([file, /\bfetch\(|XMLHttpRequest|serpapi|\/api\//i.test(source)]).toEqual([file, false]);
    for (const [file, source] of components) {
      const calls = source.match(/fetch\([^)]*\)/g) ?? [];
      expect([file, calls.every((call) => call.includes('"/api/discovery"'))]).toEqual([file, true]);
      expect([file, /\/api\/(search|discovery\/scan|eurotrip)|serpapi/i.test(source)]).toEqual([file, false]);
    }
  });
});

// ── Review regressions ───────────────────────────────────────────────────────

describe("review regressions", () => {
  it("an edit that changes the price basis never compares trip totals with fares", () => {
    const rule = createRule({ kind: "holiday", title: "Celý výlet", criteria: defaultCriteria({ origins: ["PRG"], budgetKind: "total", targetPriceCzk: 15000 }) }, NOW);
    const o = offer({ expiresAt: "2027-01-20T08:00:00Z" });
    let state: WatchState = runWatchCheck({ state: { ...EMPTY_WATCH_STATE, rules: [rule] }, offers: [o], now: NOW }).state;
    const result = draftFromForm(formFromDraft(rule, NOW), NOW, rule);
    expect(result.draft?.criteria.budgetKind).toBe("flight");
    const d = result.draft!;
    state = editRule(state, rule.id, { title: d.title, titleAuto: d.titleAuto, criteria: d.criteria, kind: d.kind }, NOW);
    const after = runWatchCheck({ state, offers: [{ ...o, lastCheckedAt: "2026-12-05T08:00:00Z" }], now: NEXT_DAY });
    expect(after.newEvents.filter((e) => e.kind === "price-drop")).toEqual([]);
    expect(Object.values(after.state.ruleObservations[rule.id]).every((obs) => obs.basis === "flight" && obs.refPriceCzk === 2000)).toBe(true);
  });

  it("over the observation cap a new cheap offer is kept and later reported as a drop, not a second new low", () => {
    const rule = createRule({ kind: "opportunity", title: "Cokoliv", criteria: defaultCriteria({ origins: ["PRG"] }) }, NOW);
    const many = Array.from({ length: 160 }, (_, i) => offer({ priceCzk: 3000 + i, expiresAt: "2027-01-20T08:00:00Z" }));
    const first = runWatchCheck({ state: { ...EMPTY_WATCH_STATE, rules: [rule] }, offers: many, now: NOW }).state;
    const fresh = offer({ priceCzk: 2000, lastCheckedAt: "2026-12-04T12:00:00Z", expiresAt: "2027-01-20T08:00:00Z" });
    const r1 = runWatchCheck({ state: first, offers: [...many, fresh], now: LATER });
    expect(r1.newEvents.map((e) => e.kind)).toEqual(["new-low"]);
    expect(fresh.id in r1.state.ruleObservations[rule.id]).toBe(true);
    expect(Object.keys(r1.state.ruleObservations[rule.id])).toHaveLength(150);
    const r2 = runWatchCheck({ state: r1.state, offers: [...many, { ...fresh, priceCzk: 1500, lastCheckedAt: "2026-12-05T08:00:00Z" }], now: NEXT_DAY });
    expect(r2.newEvents.map((e) => [e.kind, e.previousPriceCzk])).toEqual([["price-drop", 2000]]);
  });

  it("a watch from an 'Exotika' search is never wider than the search", () => {
    const d = draftFromSearchRequest({ wish: "", origins: ["PRG"], destinationMode: "any", exploreScope: "exotic", adults: 1 } as unknown as Parameters<typeof draftFromSearchRequest>[0]);
    expect(d.criteria.scope).toBe("long-haul");
    const egypt = offer({ destinationCode: "HRG", city: "Hurghada", country: "Egypt" });
    const thailand = offer({ destinationCode: "BKK", city: "Bangkok", country: "Thajsko" });
    expect(evaluate(egypt, d.criteria, NOW).result).toBe("fail");
    expect(evaluate(thailand, d.criteria, NOW).result).not.toBe("fail");
    expect(summaryText(d.criteria)).toContain("dálkové lety");
  });

  it("corrupt stored period values are unknown, never 'any date'", () => {
    const o = offer();
    const rolling = { ...defaultCriteria({ origins: ["PRG"] }), dates: { mode: "rolling", months: undefined } } as unknown as WatchCriteria;
    const month = { ...defaultCriteria({ origins: ["PRG"] }), dates: { mode: "month", month: "" } } as unknown as WatchCriteria;
    expect(evaluate(o, rolling, NOW).result).toBe("uncertain");
    expect(evaluate(o, month, NOW).result).toBe("uncertain");
  });

  it("a price drop needs a comparable itinerary: a copy without flight details is not compared", () => {
    const rule = createRule({ kind: "opportunity", title: "Barcelona", criteria: defaultCriteria({ origins: ["PRG"] }) }, NOW);
    const o = offer({ expiresAt: "2027-01-20T08:00:00Z" });
    const state = runWatchCheck({ state: { ...EMPTY_WATCH_STATE, rules: [rule] }, offers: [o], now: NOW }).state;
    const bare = { ...o, priceCzk: 1200, lastCheckedAt: "2026-12-05T08:00:00Z", flight: { ...o.flight, outbound: [], inbound: [] } };
    const after = runWatchCheck({ state, offers: [bare], now: NEXT_DAY });
    expect(after.newEvents.filter((e) => e.kind === "price-drop")).toEqual([]);
  });
});
