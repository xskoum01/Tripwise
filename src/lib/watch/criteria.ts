import { isExpired } from "@/lib/discovery/catalogue";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { BudgetKind, WatchCriteria } from "./model";
import { scopeOfCountry } from "./scope";

/**
 * Criterion checks of watch rules. Each check answers "ok", "fail" or
 * "unknown": missing information is never treated as compliance — an offer
 * with an unknown answer is reported as uncertain ("nejisté") and does not
 * raise alerts.
 */

export type CheckOutcome = { outcome: "ok" } | { outcome: "fail"; reason: string } | { outcome: "unknown"; reason: string };
export type CriterionCheck = (offer: CatalogueOffer, criteria: WatchCriteria) => CheckOutcome;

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
  return Boolean(offer.departDate && offer.returnDate && offer.departDate <= offer.returnDate);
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

export const checkReturnAirport: CriterionCheck = (offer, c) => {
  if (!c.returnAirports || c.returnAirports.length === 0) return OK;
  // Catalogue offers are round trips back to the departure airport; the last inbound segment confirms it when known.
  const inbound = offer.flight.inbound;
  const arrival = inbound.length > 0 ? inbound[inbound.length - 1].destination : offer.origin;
  return c.returnAirports.includes(arrival) ? OK : fail("jiné letiště příletu");
};

export const checkDestination: CriterionCheck = (offer, c) => {
  const d = c.destination;
  if (!d) return OK;
  if (d.place) {
    const place = normalize(d.place);
    return place === normalize(offer.city) || place === normalize(offer.country) || place === normalize(offer.destinationCode) ? OK : fail("jiná destinace");
  }
  if ((d.codes && d.codes.length > 0) || d.city) {
    const byCode = d.codes?.includes(offer.destinationCode) ?? false;
    const byCity = d.city !== undefined && normalize(d.city) === normalize(offer.city) && (!d.country || normalize(d.country) === normalize(offer.country));
    return byCode || byCity ? OK : fail("jiná destinace");
  }
  if (d.country) return normalize(d.country) === normalize(offer.country) ? OK : fail("jiná země");
  return OK;
};

const WARM_C = 18;

export const checkHolidayType: CriterionCheck = (offer, c) => {
  switch (c.holidayType) {
    case "sea":
      return offer.categories.includes("sea") ? OK : fail("není u moře");
    case "city":
      return offer.categories.includes("city") ? OK : fail("není město");
    case "warm": {
      const temp = offer.weather?.maxTempC;
      if (temp === undefined) return unknown("neznámé počasí");
      return temp >= WARM_C ? OK : fail("není teplo");
    }
    default:
      return OK;
  }
};

export const checkScope: CriterionCheck = (offer, c) => {
  if (c.scope === "world") return OK;
  const scope = scopeOfCountry(offer.country);
  if (!scope) return unknown("neznámá země");
  return scope === c.scope ? OK : fail(c.scope === "europe" ? "mimo Evropu" : "v Evropě");
};

export const checkDates: CriterionCheck = (offer, c) => {
  const d = c.dates;
  switch (d.mode) {
    case "exact":
      return offer.departDate === d.departDate && offer.returnDate === d.returnDate ? OK : fail("jiný termín");
    case "window":
      return offer.departDate >= d.from && offer.departDate <= d.to ? OK : fail("mimo termín");
    case "month":
      return offer.departDate.startsWith(d.month) ? OK : fail("jiný měsíc");
    default:
      return OK;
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
  return price <= c.targetPriceCzk ? OK : fail("nad cílovou cenou");
};

/** Criteria every flexible rule applies (destination / holiday / opportunity). */
export const FLEXIBLE_CHECKS: CriterionCheck[] = [checkOrigin, checkReturnAirport, checkDestination, checkHolidayType, checkScope, checkDates, checkNights, checkDirect, checkTemperature, checkPriceCeiling];

export function evaluate(offer: CatalogueOffer, criteria: WatchCriteria, checks: CriterionCheck[] = FLEXIBLE_CHECKS): Verdict {
  const outcomes = checks.map((check) => check(offer, criteria));
  const failed = outcomes.flatMap((o) => (o.outcome === "fail" ? [o.reason] : []));
  if (failed.length > 0) return { result: "fail", reasons: failed };
  const unknowns = outcomes.flatMap((o) => (o.outcome === "unknown" ? [o.reason] : []));
  return unknowns.length > 0 ? { result: "uncertain", reasons: unknowns } : { result: "match" };
}
