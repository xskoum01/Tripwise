import type { CatalogueOffer } from "@/lib/discovery/types";
import { itinerarySignature } from "@/lib/flights/itinerarySignature";
import { variantMetrics } from "@/lib/flights/variantPolicy";
import { checkDirect, comparablePrice, evaluate, isWatchableOffer } from "./criteria";
import {
  WATCH_LIMITS,
  todayOf,
  withCurrentStatus,
  type EurotripRule,
  type ExactFlightRule,
  type FlexibleRule,
  type PriceDropThreshold,
  type PricePoint,
  type WatchEvent,
  type WatchEventKind,
  type WatchOfferSummary,
  type WatchRule,
  type WatchState,
} from "./model";

/**
 * Watch Matching Engine — pure functions over data that is already loaded
 * (catalogue snapshot from /api/discovery, stored snapshots). It never
 * fetches anything: no provider, no API, no network. The same functions can
 * run in a future server-side job with another storage implementation.
 */

// ── Matching one rule ────────────────────────────────────────────────────────

export type UncertainOffer = { offer: CatalogueOffer; reasons: string[] };

export type RuleMatch =
  | { kind: "flexible"; matches: CatalogueOffer[]; uncertain: UncertainOffer[]; best?: CatalogueOffer }
  | {
      kind: "exact";
      /** available = the watched flight is in the data; changed = same id, different flights; unavailable = not found / expired. */
      availability: "available" | "changed" | "unavailable";
      current?: CatalogueOffer;
      betterDates: CatalogueOffer[];
      betterConnections: CatalogueOffer[];
    }
  | { kind: "eurotrip"; snapshot?: EurotripSnapshot };

/** Current price of a saved Eurotrip, provided by the Eurotrip module (never fetched here). */
export type EurotripSnapshot = { eurotripId: string; priceCzk: number; at: string; title?: string };

const byPrice = (budgetKind: "flight" | "total") => (a: CatalogueOffer, b: CatalogueOffer) =>
  (comparablePrice(a, budgetKind) ?? Infinity) - (comparablePrice(b, budgetKind) ?? Infinity) || a.departDate.localeCompare(b.departDate);

/** Meaningful decrease: at least `percent` % AND at least `minCzk` (per person). */
export function isMeaningfulDrop(previous: number, current: number, threshold: PriceDropThreshold): boolean {
  const drop = previous - current;
  return drop > 0 && drop >= threshold.minCzk && drop * 100 >= previous * threshold.percent;
}

/** Merges data sources by offer id, keeping the most recently checked copy, and drops ineligible/expired offers. */
export function usableOffers(sources: CatalogueOffer[], now: Date): CatalogueOffer[] {
  const byId = new Map<string, CatalogueOffer>();
  for (const offer of sources) {
    const known = byId.get(offer.id);
    if (!known || offer.lastCheckedAt > known.lastCheckedAt) byId.set(offer.id, offer);
  }
  return [...byId.values()].filter((offer) => isWatchableOffer(offer, now));
}

function matchFlexible(rule: FlexibleRule, offers: CatalogueOffer[]): RuleMatch {
  const matches: CatalogueOffer[] = [];
  const uncertain: UncertainOffer[] = [];
  for (const offer of offers) {
    const verdict = evaluate(offer, rule.criteria);
    if (verdict.result === "match") matches.push(offer);
    else if (verdict.result === "uncertain") uncertain.push({ offer, reasons: verdict.reasons });
  }
  matches.sort(byPrice(rule.criteria.budgetKind));
  return { kind: "flexible", matches, uncertain, best: matches[0] };
}

const sameDestination = (a: CatalogueOffer, b: CatalogueOffer) => a.origin === b.origin && a.city === b.city && a.country === b.country;
const signatureOf = (offer: CatalogueOffer) => itinerarySignature(offer.flight.outbound, offer.flight.inbound);
const isComplete = (offer: CatalogueOffer) => (offer.flight.completeness ?? "complete") === "complete" && signatureOf(offer) !== undefined;

/** Fewer stops, or the same stops and at least an hour shorter (both itineraries fully known). */
function isBetterConnection(candidate: CatalogueOffer, watched: CatalogueOffer): boolean {
  if (!isComplete(candidate) || !isComplete(watched)) return false;
  const a = variantMetrics({ priceCzk: candidate.priceCzk, outbound: candidate.flight.outbound, inbound: candidate.flight.inbound });
  const b = variantMetrics({ priceCzk: watched.priceCzk, outbound: watched.flight.outbound, inbound: watched.flight.inbound });
  if (a.stops !== b.stops) return a.stops < b.stops;
  return a.durationMinutes !== undefined && b.durationMinutes !== undefined && b.durationMinutes - a.durationMinutes >= 60;
}

/** Comparable price of a better connection: at most +5 % over the watched flight. */
export const BETTER_CONNECTION_PRICE_RATIO = 1.05;
/** Other dates of the same trip: stay length within ±2 nights unless the rule says otherwise. */
const BETTER_DATES_NIGHTS_SLACK = 2;

function matchExact(rule: ExactFlightRule, offers: CatalogueOffer[], now: Date): RuleMatch {
  const watched = rule.exact.snapshot;
  const found = offers.find((offer) => offer.id === rule.exact.offerId);
  const currentSignature = found ? signatureOf(found) : undefined;
  const availability = !found ? "unavailable" : rule.exact.signature && currentSignature && currentSignature !== rule.exact.signature ? "changed" : "available";
  const reference = availability === "available" && found ? found : watched;
  const referencePrice = reference.priceCzk;
  const today = todayOf(now);
  const minNights = rule.criteria.minNights ?? Math.max(1, watched.nights - BETTER_DATES_NIGHTS_SLACK);
  const maxNights = rule.criteria.maxNights ?? watched.nights + BETTER_DATES_NIGHTS_SLACK;

  const others = offers.filter((offer) => offer.id !== rule.exact.offerId && sameDestination(offer, watched) && checkDirect(offer, rule.criteria).outcome === "ok");
  const betterDates = others
    .filter((offer) => (offer.departDate !== watched.departDate || offer.returnDate !== watched.returnDate) && offer.departDate >= today)
    .filter((offer) => offer.nights >= minNights && offer.nights <= maxNights)
    .filter((offer) => isMeaningfulDrop(referencePrice, offer.priceCzk, rule.criteria.priceDrop))
    .sort(byPrice("flight"));
  const betterConnections = others
    .filter((offer) => offer.departDate === watched.departDate && offer.returnDate === watched.returnDate)
    .filter((offer) => offer.priceCzk <= referencePrice * BETTER_CONNECTION_PRICE_RATIO && isBetterConnection(offer, reference))
    .sort(byPrice("flight"));

  return { kind: "exact", availability, current: availability === "unavailable" ? undefined : found, betterDates, betterConnections };
}

export function matchRule(rule: WatchRule, offers: CatalogueOffer[], now: Date, eurotrips: EurotripSnapshot[] = []): RuleMatch {
  switch (rule.kind) {
    case "exact-flight":
      return matchExact(rule, offers, now);
    case "eurotrip":
      return { kind: "eurotrip", snapshot: eurotrips.find((trip) => trip.eurotripId === rule.eurotrip.eurotripId) };
    default:
      return matchFlexible(rule, offers);
  }
}

// ── Events ───────────────────────────────────────────────────────────────────

export function summarizeOffer(offer: CatalogueOffer): WatchOfferSummary {
  return {
    offerId: offer.id,
    origin: offer.origin,
    destinationCode: offer.destinationCode,
    city: offer.city,
    country: offer.country,
    departDate: offer.departDate,
    returnDate: offer.returnDate,
    nights: offer.nights,
    priceCzk: offer.priceCzk,
    totalTripEstimateCzk: offer.totalTripEstimateCzk,
    direct: offer.flight.direct,
  };
}

/** Price bucket of an event key: the same alert is not repeated for a change of a few crowns. */
export const PRICE_BUCKET_CZK = 100;
const bucket = (price: number) => String(Math.floor(price / PRICE_BUCKET_CZK));

/**
 * Stable key of an alert: rule + subject (offer / Eurotrip) + kind + price
 * bucket. "New match" is raised once per offer whatever its price; "target
 * reached" once per offer and target.
 */
export function eventKey(ruleId: string, subjectId: string, kind: WatchEventKind, discriminator: string | number = "-"): string {
  return `${ruleId}|${subjectId}|${kind}|${discriminator}`;
}

type Draft = Omit<WatchEvent, "createdAt" | "readAt">;

function offerEvent(rule: WatchRule, kind: WatchEventKind, offer: CatalogueOffer, price: number, discriminator: string | number, previousPriceCzk?: number): Draft {
  return { key: eventKey(rule.id, offer.id, kind, discriminator), ruleId: rule.id, kind, priceCzk: price, previousPriceCzk, offer: summarizeOffer(offer) };
}

type RuleOutcome = { rule: WatchRule; events: Draft[]; quietKeys: string[]; offerPoints: Array<[string, PricePoint]>; rulePoint?: PricePoint };

function flexibleOutcome(rule: FlexibleRule, match: Extract<RuleMatch, { kind: "flexible" }>, seen: Set<string>, nowIso: string): RuleOutcome {
  const price = (offer: CatalogueOffer) => comparablePrice(offer, rule.criteria.budgetKind) as number;
  const fresh = match.matches.filter((offer) => !seen.has(eventKey(rule.id, offer.id, "new-match")));
  // One alert per destination (its cheapest new offer), a few per check; the rest stay visible on the rule card.
  const perDestination = new Map<string, CatalogueOffer>();
  for (const offer of fresh) if (!perDestination.has(`${offer.city}|${offer.country}`)) perDestination.set(`${offer.city}|${offer.country}`, offer);
  const alerted = [...perDestination.values()].slice(0, WATCH_LIMITS.eventsPerRuleCheck);
  const events: Draft[] = alerted.map((offer) => offerEvent(rule, "new-match", offer, price(offer), "-"));
  const quietKeys = fresh.filter((offer) => !alerted.includes(offer)).map((offer) => eventKey(rule.id, offer.id, "new-match"));

  const best = match.best;
  let baseline = rule.baselinePriceCzk;
  if (best) {
    const bestPrice = price(best);
    const alertedBest = alerted.includes(best);
    if (!alertedBest && baseline !== undefined && isMeaningfulDrop(baseline, bestPrice, rule.criteria.priceDrop)) {
      const drop = offerEvent(rule, "price-drop", best, bestPrice, bucket(bestPrice), baseline);
      if (!seen.has(drop.key)) events.push(drop);
      baseline = bestPrice;
    }
    if (alertedBest || baseline === undefined) baseline = bestPrice;
  }
  return { rule: { ...rule, baselinePriceCzk: baseline }, events, quietKeys, offerPoints: [], rulePoint: best ? { at: nowIso, priceCzk: price(best), offerId: best.id } : undefined };
}

function exactOutcome(rule: ExactFlightRule, match: Extract<RuleMatch, { kind: "exact" }>, seen: Set<string>, nowIso: string): RuleOutcome {
  const events: Draft[] = [];
  const current = match.availability === "available" ? match.current : undefined;
  let next: ExactFlightRule = rule;
  const offerPoints: Array<[string, PricePoint]> = [];
  if (current) {
    const flightPrice = current.priceCzk;
    offerPoints.push([current.id, { at: nowIso, priceCzk: flightPrice }]);
    const target = rule.criteria.targetPriceCzk;
    const targetPrice = comparablePrice(current, rule.criteria.budgetKind);
    if (target !== undefined && targetPrice !== undefined && targetPrice <= target) events.push(offerEvent(rule, "target-reached", current, targetPrice, target));
    const baseline = rule.baselinePriceCzk ?? rule.exact.snapshot.priceCzk;
    let nextBaseline = baseline;
    if (isMeaningfulDrop(baseline, flightPrice, rule.criteria.priceDrop)) {
      events.push(offerEvent(rule, "price-drop", current, flightPrice, bucket(flightPrice), baseline));
      nextBaseline = flightPrice;
    }
    // Keep the stored snapshot current (newer check, price, weather).
    next = { ...rule, baselinePriceCzk: nextBaseline, exact: { ...rule.exact, snapshot: current.lastCheckedAt >= rule.exact.snapshot.lastCheckedAt ? current : rule.exact.snapshot } };
  }
  const reference = current?.priceCzk ?? rule.exact.snapshot.priceCzk;
  const dates = match.betterDates[0];
  if (dates) events.push(offerEvent(rule, "better-dates", dates, dates.priceCzk, bucket(dates.priceCzk), reference));
  const connection = match.betterConnections[0];
  if (connection) events.push(offerEvent(rule, "better-connection", connection, connection.priceCzk, bucket(connection.priceCzk), reference));
  return { rule: next, events: events.filter((event) => !seen.has(event.key)), quietKeys: [], offerPoints };
}

function eurotripOutcome(rule: EurotripRule, match: Extract<RuleMatch, { kind: "eurotrip" }>, seen: Set<string>): RuleOutcome {
  const snapshot = match.snapshot;
  if (!snapshot || !Number.isFinite(snapshot.priceCzk) || snapshot.priceCzk <= 0) return { rule, events: [], quietKeys: [], offerPoints: [] };
  const events: Draft[] = [];
  const base = { ruleId: rule.id, eurotripId: snapshot.eurotripId, priceCzk: snapshot.priceCzk };
  const target = rule.criteria.targetPriceCzk;
  if (target !== undefined && snapshot.priceCzk <= target) events.push({ ...base, key: eventKey(rule.id, snapshot.eurotripId, "target-reached", target), kind: "target-reached" });
  let baseline = rule.baselinePriceCzk;
  if (baseline !== undefined && isMeaningfulDrop(baseline, snapshot.priceCzk, rule.criteria.priceDrop)) {
    events.push({ ...base, key: eventKey(rule.id, snapshot.eurotripId, "price-drop", bucket(snapshot.priceCzk)), kind: "price-drop", previousPriceCzk: baseline });
    baseline = snapshot.priceCzk;
  }
  if (baseline === undefined) baseline = snapshot.priceCzk;
  return { rule: { ...rule, baselinePriceCzk: baseline }, events: events.filter((event) => !seen.has(event.key)), quietKeys: [], offerPoints: [], rulePoint: { at: snapshot.at, priceCzk: snapshot.priceCzk } };
}

function outcomeFor(rule: WatchRule, match: RuleMatch, seen: Set<string>, nowIso: string): RuleOutcome {
  if (rule.kind === "exact-flight" && match.kind === "exact") return exactOutcome(rule, match, seen, nowIso);
  if (rule.kind === "eurotrip" && match.kind === "eurotrip") return eurotripOutcome(rule, match, seen);
  if (match.kind === "flexible" && rule.kind !== "exact-flight" && rule.kind !== "eurotrip") return flexibleOutcome(rule, match, seen, nowIso);
  return { rule, events: [], quietKeys: [], offerPoints: [] };
}

/** Appends a point when the price (or best offer) changed since the last one; capped. */
export function appendPoint(points: PricePoint[] | undefined, point: PricePoint): PricePoint[] {
  const list = points ?? [];
  const last = list[list.length - 1];
  if (last && last.priceCzk === point.priceCzk && last.offerId === point.offerId) return list;
  return [...list, point].slice(-WATCH_LIMITS.historyPoints);
}

// ── Full check ───────────────────────────────────────────────────────────────

export type WatchCheckInput = {
  state: WatchState;
  /** Catalogue offers already loaded in the page (e.g. /api/discovery snapshot). */
  offers: CatalogueOffer[];
  /** Other stored snapshots (e.g. favourites). Rule snapshots are always included. */
  snapshots?: CatalogueOffer[];
  /** Saved Eurotrip prices, when the Eurotrip module provides them. */
  eurotrips?: EurotripSnapshot[];
  now: Date;
};

export type WatchCheckResult = { state: WatchState; newEvents: WatchEvent[]; matches: Record<string, RuleMatch> };

/**
 * Evaluates every active rule, raises new (deduplicated) events and records
 * price histories. Paused and ended rules are skipped; rules whose dates are
 * in the past end here.
 */
export function runWatchCheck({ state, offers, snapshots = [], eurotrips = [], now }: WatchCheckInput): WatchCheckResult {
  const nowIso = now.toISOString();
  const rules = state.rules.map((rule) => withCurrentStatus(rule, now));
  const ruleSnapshots = rules.flatMap((rule) => (rule.kind === "exact-flight" ? [rule.exact.snapshot] : []));
  const pool = usableOffers([...ruleSnapshots, ...snapshots, ...offers], now);
  const seen = new Set(state.seenEventKeys);
  const newEvents: WatchEvent[] = [];
  const offerHistory = { ...state.offerHistory };
  const ruleHistory = { ...state.ruleHistory };
  const matches: Record<string, RuleMatch> = {};

  const nextRules = rules.map((rule) => {
    if (rule.status !== "active") return rule;
    const match = matchRule(rule, pool, now, eurotrips);
    matches[rule.id] = match;
    const outcome = outcomeFor(rule, match, seen, nowIso);
    for (const draft of outcome.events) {
      seen.add(draft.key);
      newEvents.push({ ...draft, createdAt: nowIso });
    }
    outcome.quietKeys.forEach((key) => seen.add(key));
    for (const [offerId, point] of outcome.offerPoints) offerHistory[offerId] = appendPoint(offerHistory[offerId], point);
    if (outcome.rulePoint) ruleHistory[rule.id] = appendPoint(ruleHistory[rule.id], outcome.rulePoint);
    return { ...outcome.rule, lastCheckedAt: nowIso };
  });

  return {
    state: {
      ...state,
      rules: nextRules,
      events: [...newEvents, ...state.events].slice(0, WATCH_LIMITS.events),
      seenEventKeys: [...seen].slice(-WATCH_LIMITS.seenKeys),
      offerHistory,
      ruleHistory,
    },
    newEvents,
    matches,
  };
}
