import { checkSchedule as evaluateSchedule, hasSchedule, tripTimesFrom } from "@/lib/search/schedule";
import { toCzechCountry } from "@/lib/destinations/countries";
import { isExpired } from "@/lib/discovery/catalogue";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { addMonths } from "@/lib/eurotrip/dates";
import { spansWeekend } from "@/lib/search/durationPolicy";
import { destinationsOf, todayOf, travelTypesOf, type BudgetKind, type TravelType, type WatchCriteria, type WatchDestination } from "./model";
import { placeOfOffer, scopeIncludes } from "./scope";

/**
 * Criterion checks of watch rules. Each check answers "ok", "fail" or
 * "unknown": missing information is never treated as compliance — an offer
 * with an unknown answer is reported as uncertain ("nejisté") and does not
 * raise alerts.
 */

export type CheckOutcome = { outcome: "ok" } | { outcome: "fail"; reason: string } | { outcome: "unknown"; reason: string };
/** `now` decides rolling windows ("next 3 months" is recomputed at each evaluation). */
export type CriterionCheck = (offer: CatalogueOffer, criteria: WatchCriteria, now: Date) => CheckOutcome;

export type Verdict = { result: "match" } | { result: "fail"; reasons: string[] } | { result: "uncertain"; reasons: string[] };

const OK: CheckOutcome = { outcome: "ok" };
const fail = (reason: string): CheckOutcome => ({ outcome: "fail", reason });
const unknown = (reason: string): CheckOutcome => ({ outcome: "unknown", reason });

/**
 * Offers the engine may use: real, priced, not expired. Mirrors the discovery
 * eligibility gate (no mock/demo, sandbox/test or search-only data) for
 * stored snapshots that did not come through the catalogue.
 */
export function isWatchableOffer(offer: CatalogueOffer, now: Date): boolean {
  if (isExpired(offer, now)) return false;
  const source = offer.source;
  if (!source || source.provider === "mock" || source.provider === "airline-search-link") return false;
  if (source.availabilityStatus === "mock") return false;
  if (source.sourceConfidence === "demo" || source.sourceConfidence === "search-only" || source.sourceConfidence === "official-test") return false;
  if (!Number.isFinite(offer.priceCzk) || offer.priceCzk <= 0) return false;
  // A departure in the past is never an opportunity, whatever the offer's expiry says.
  if (!offer.departDate || offer.departDate < todayOf(now)) return false;
  return Boolean(offer.returnDate && offer.departDate <= offer.returnDate);
}

/** Per-person price compared with the target: flight fare or estimated whole trip. */
export function comparablePrice(offer: CatalogueOffer, budgetKind: BudgetKind): number | undefined {
  const value = budgetKind === "total" ? offer.totalTripEstimateCzk : offer.priceCzk;
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

/** True / false when the offer is known to be direct or not; undefined when it cannot be told. */
export function isDirect(offer: CatalogueOffer): boolean | undefined {
  const completeness = offer.flight.completeness ?? "complete";
  if (!offer.flight.direct) return false;
  // Only the outbound leg is known: a direct outbound says nothing about the return.
  if (completeness === "outbound-only") return undefined;
  return true;
}

const normalize = (value: string | undefined) => (value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

export const checkOrigin: CriterionCheck = (offer, c) => (c.origins.length === 0 || c.origins.includes(offer.origin) ? OK : fail("jiné letiště odletu"));

/**
 * The trip must come back to an airport the traveller can use: one of the
 * rule's return airports, or — none given — one of its departure airports.
 * Catalogue offers are round trips; the last inbound segment confirms where
 * they land when the inbound leg is known.
 */
export const checkReturnAirport: CriterionCheck = (offer, c) => {
  const allowed = c.returnAirports && c.returnAirports.length > 0 ? c.returnAirports : c.origins.length > 0 ? [...c.origins, offer.origin] : undefined;
  if (!allowed) return OK;
  const inbound = offer.flight.inbound;
  const arrival = inbound.length > 0 ? inbound[inbound.length - 1].destination : offer.origin;
  return allowed.includes(arrival) ? OK : fail("jiné letiště příletu");
};

/** One destination of a rule: free text (city, country or code), airport codes / city, or a whole country. */
export function matchesDestination(offer: Pick<CatalogueOffer, "city" | "country" | "destinationCode">, d: WatchDestination): boolean {
  const country = normalize(toCzechCountry(offer.country));
  if (d.place) {
    const place = normalize(d.place);
    return place === normalize(offer.city) || place === normalize(offer.country) || place === country || place === normalize(offer.destinationCode);
  }
  if ((d.codes && d.codes.length > 0) || d.city) {
    const byCode = d.codes?.includes(offer.destinationCode) ?? false;
    const byCity = d.city !== undefined && normalize(d.city) === normalize(offer.city) && (!d.country || normalize(toCzechCountry(d.country)) === country);
    return byCode || byCity;
  }
  if (d.country) return normalize(toCzechCountry(d.country)) === country;
  // A destination without any usable value never matches (it would otherwise mean "anywhere").
  return false;
}

export const checkDestination: CriterionCheck = (offer, c) => {
  const destinations = destinationsOf(c);
  if (destinations.length === 0) return OK;
  return destinations.some((d) => matchesDestination(offer, d)) ? OK : fail("jiná destinace");
};

const WARM_C = 18;
/** "Víkendy" = a short stay (1–3 nights) that includes a Friday or Saturday night (same rule as the search). */
export const WEEKEND_MAX_NIGHTS = 3;

function checkType(offer: CatalogueOffer, type: TravelType): CheckOutcome {
  switch (type) {
    case "sea":
      return offer.categories.includes("sea") ? OK : fail("není u moře");
    case "city":
      return offer.categories.includes("city") ? OK : fail("není město");
    case "warm": {
      const temp = offer.weather?.maxTempC;
      if (temp === undefined) return unknown("neznámé počasí");
      return temp >= WARM_C ? OK : fail("není teplo");
    }
    case "weekend":
      return offer.nights >= 1 && offer.nights <= WEEKEND_MAX_NIGHTS && spansWeekend(offer.departDate, offer.returnDate) ? OK : fail("není víkend");
  }
}

/** Travel types are alternatives (OR): one satisfied type is enough; unknown only when none is satisfied. */
export const checkTravelTypes: CriterionCheck = (offer, c) => {
  const types = travelTypesOf(c);
  if (types.length === 0) return OK;
  const outcomes = types.map((type) => checkType(offer, type));
  if (outcomes.some((o) => o.outcome === "ok")) return OK;
  const unknownOne = outcomes.find((o) => o.outcome === "unknown");
  if (unknownOne) return unknownOne;
  return fail(outcomes.map((o) => (o.outcome === "fail" ? o.reason : "")).filter(Boolean).join(" ani "));
};

/** A search-derived "weekend" condition (AND): the stay includes a Friday or Saturday night. */
export const checkWeekendOnly: CriterionCheck = (offer, c) => (!c.weekendOnly || spansWeekend(offer.departDate, offer.returnDate) ? OK : fail("není přes víkend"));

/** Kept for callers of the previous name. */
export const checkHolidayType = checkTravelTypes;

export const checkScope: CriterionCheck = (offer, c) => {
  const included = scopeIncludes(c.scope, placeOfOffer(offer));
  if (included === undefined) return unknown("neznámá oblast");
  return included ? OK : fail("mimo zvolenou oblast");
};

export const checkDates: CriterionCheck = (offer, c, now) => {
  const d = c.dates;
  switch (d.mode) {
    case "any":
      return OK;
    case "exact":
      return offer.departDate === d.departDate && offer.returnDate === d.returnDate ? OK : fail("jiný termín");
    case "window":
      return offer.departDate >= d.from && offer.departDate <= d.to ? OK : fail("mimo termín");
    case "range":
      // The whole trip: earliest departure … latest return.
      return offer.departDate >= d.from && offer.returnDate <= d.to ? OK : fail("mimo termín");
    case "rolling": {
      // Corrupt stored values never widen the rule.
      if (!Number.isInteger(d.months) || d.months < 1) return unknown("neznámý termín");
      const today = todayOf(now);
      return offer.departDate >= today && offer.returnDate <= addMonths(today, d.months) ? OK : fail("mimo termín");
    }
    case "month":
      if (typeof d.month !== "string" || !/^\d{4}-\d{2}$/.test(d.month)) return unknown("neznámý termín");
      return offer.departDate.startsWith(`${d.month}-`) ? OK : fail("jiný měsíc");
    default:
      // Unknown stored mode: never treated as "any date".
      return unknown("neznámý termín");
  }
};

export const checkNights: CriterionCheck = (offer, c) => {
  if (c.minNights !== undefined && offer.nights < c.minNights) return fail("kratší pobyt");
  if (c.maxNights !== undefined && offer.nights > c.maxNights) return fail("delší pobyt");
  return OK;
};

export const checkDirect: CriterionCheck = (offer, c) => {
  if (!c.directOnly) return OK;
  const direct = isDirect(offer);
  if (direct === undefined) return unknown("nevíme, zda je let přímý");
  return direct ? OK : fail("let s přestupem");
};

export const checkTemperature: CriterionCheck = (offer, c) => {
  if (c.minTemperatureC === undefined) return OK;
  const temp = offer.weather?.maxTempC;
  if (temp === undefined) return unknown("neznámé počasí");
  return temp >= c.minTemperatureC ? OK : fail("chladněji, než chceš");
};

export const checkPriceCeiling: CriterionCheck = (offer, c) => {
  if (c.targetPriceCzk === undefined) return OK;
  const price = comparablePrice(offer, c.budgetKind);
  if (price === undefined) return unknown("neznámý odhad ceny celého výletu");
  return price <= c.targetPriceCzk ? OK : fail(c.budgetKind === "total" ? "celý výlet nad limitem" : "letenka nad limitem");
};

export const checkTripBudget: CriterionCheck = (offer, c) => {
  if (c.maxTripCzk === undefined) return OK;
  const total = comparablePrice(offer, "total");
  if (total === undefined) return unknown("neznámý odhad ceny celého výletu");
  return total <= c.maxTripCzk ? OK : fail("celý výlet nad limitem");
};

/** Weekdays and times from the search; a strict miss fails, unknown flight times are "uncertain" (never a match). */
export const checkSchedule: CriterionCheck = (offer, c) => {
  if (!c.schedule || !hasSchedule(c.schedule)) return OK;
  const verdict = evaluateSchedule(tripTimesFrom({ departDate: offer.departDate, returnDate: offer.returnDate, outbound: offer.flight.outbound, inbound: offer.flight.inbound }), c.schedule);
  const strict = verdict.checks.filter((x) => !x.soft);
  const violated = strict.find((x) => x.status === "violated");
  if (violated) return fail(violated.note);
  const open = strict.find((x) => x.status === "unknown");
  return open ? unknown(open.note) : OK;
};

/** Criteria every flexible rule applies (destination / holiday / opportunity). */
export const FLEXIBLE_CHECKS: CriterionCheck[] = [
  checkOrigin,
  checkReturnAirport,
  checkDestination,
  checkTravelTypes,
  checkWeekendOnly,
  checkScope,
  checkDates,
  checkNights,
  checkDirect,
  checkTemperature,
  checkPriceCeiling,
  checkTripBudget,
  checkSchedule,
];

/** Independent criteria are combined with AND; values inside one criterion (airports, destinations, types) with OR. */
export function evaluate(offer: CatalogueOffer, criteria: WatchCriteria, now: Date = new Date(), checks: CriterionCheck[] = FLEXIBLE_CHECKS): Verdict {
  const outcomes = checks.map((check) => check(offer, criteria, now));
  const failed = outcomes.flatMap((o) => (o.outcome === "fail" ? [o.reason] : []));
  if (failed.length > 0) return { result: "fail", reasons: failed };
  const unknowns = outcomes.flatMap((o) => (o.outcome === "unknown" ? [o.reason] : []));
  return unknowns.length > 0 ? { result: "uncertain", reasons: unknowns } : { result: "match" };
}
