import type { ScheduleConstraints } from "@/lib/search/schedule";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { OriginAirport } from "@/lib/search/types";

/**
 * Watch rules (Hlídač) — pure model, defaults and migration of stored data.
 *
 * A rule says *what* the user wants to hear about; the matching engine
 * (matching.ts) evaluates rules against catalogue offers that are already
 * loaded in the page. Rules are independent of favourites: an exact-flight
 * rule keeps its own snapshot of the offer.
 *
 * Prices are always **per person** (catalogue `priceCzk` is the round-trip
 * fare per person, `totalTripEstimateCzk` the estimated trip cost per person).
 */

export type WatchKind = "exact-flight" | "destination" | "holiday" | "opportunity" | "eurotrip";
/** Kinds created by the one "Nový hlídač" form (travel opportunity monitoring); kept apart for backward compatibility. */
export type FlexibleKind = "destination" | "holiday" | "opportunity";
export type WatchStatus = "active" | "paused" | "ended";
/** Legacy single holiday type (rules saved before multi-select travel types). */
export type HolidayType = "any" | "sea" | "city" | "warm";
/**
 * Travel types of a flexible rule (OR between them). Each is evaluated from a
 * different kind of data: destination character (sea, city), weather (warm)
 * or stay length + weekday (weekend).
 */
export type TravelType = "sea" | "city" | "warm" | "weekend";
/**
 * Where the destination lies. "world" = no restriction; "exotic" = outside
 * Europe; continents; and world regions an intelligent search can produce.
 * "long-haul" is the search's "Exotika" (long-haul regions only — without
 * North Africa and the Middle East), so a rule from such a search is never
 * wider than the search. Rules from an "Asie" / "Afrika" search use the
 * continent, which can be narrower than the search (the search counts every
 * Indian Ocean island to both).
 */
export type GeoScope =
  | "world"
  | "europe"
  | "exotic"
  | "asia"
  | "africa"
  | "north-america"
  | "south-america"
  | "oceania"
  | "southeast-asia"
  | "indian-ocean"
  | "middle-east"
  | "caribbean"
  | "long-haul";
/** What the target price is compared with: the flight fare or the estimated whole trip (both per person). */
export type BudgetKind = "flight" | "total";

/**
 * When the trip takes place.
 * - any: long-term, no date restriction (every currently available future offer)
 * - rolling: the whole trip within the next `months` months, recomputed at each evaluation
 * - month: departure in the month
 * - range: the whole trip between `from` (earliest departure) and `to` (latest return)
 * - window (legacy, still evaluated as saved): departure between `from` and `to`
 * - exact: these exact dates
 */
export type WatchDates =
  | { mode: "any" }
  | { mode: "rolling"; months: number }
  | { mode: "exact"; departDate: string; returnDate: string }
  | { mode: "window"; from: string; to: string; label?: string }
  | { mode: "range"; from: string; to: string }
  | { mode: "month"; month: string /* YYYY-MM */ };

/** How far ahead a watch can look (month options, range bounds). The catalogue holds offers ~10 months ahead. */
export const WATCH_HORIZON_MONTHS = 12;
/** Length of the default rolling window ("Kdykoliv v následujících 3 měsících"). */
export const ROLLING_MONTHS = 3;

export type WatchDestination = {
  /** Display label, e.g. "Barcelona" or "Itálie". */
  label: string;
  /** Destination airport codes (any of them matches). */
  codes?: string[];
  city?: string;
  country?: string;
  /** Free text typed in the editor: matches a city, a country or an airport code. */
  place?: string;
};

/** A meaningful price decrease: at least `percent` % AND at least `minCzk` per person. */
export type PriceDropThreshold = { percent: number; minCzk: number };

export type WatchCriteria = {
  /** Departure airports; empty = any departure airport (legacy rules only — the form requires at least one). */
  origins: OriginAirport[];
  /** Return airports (Eurotrip, future open-jaw trips); empty/undefined = back to one of the departure airports. */
  returnAirports?: string[];
  /** Legacy single destination; read through `destinationsOf`. */
  destination?: WatchDestination;
  /** Destinations (any of them matches); empty/undefined = anywhere. */
  destinations?: WatchDestination[];
  /** Legacy single holiday type; read through `travelTypesOf`. */
  holidayType: HolidayType;
  /** Travel types (any of them matches); empty/undefined = any type. Supersedes `holidayType`. */
  travelTypes?: TravelType[];
  /** Strict "over a weekend" from an intelligent search ("víkend u moře"): AND with the types, kept as the search meant it. */
  weekendOnly?: boolean;
  scope: GeoScope;
  dates: WatchDates;
  minNights?: number;
  maxNights?: number;
  /** Per person. Flexible rules: price ceiling of a match. Exact flight / Eurotrip: "target reached" alert. */
  targetPriceCzk?: number;
  /** What `targetPriceCzk` is compared with. New rules use "flight"; "total" is kept for legacy rules. */
  budgetKind: BudgetKind;
  /** Per person: ceiling of the estimated whole trip (flights + stay), strict; an unknown estimate never passes. */
  maxTripCzk?: number;
  priceDrop: PriceDropThreshold;
  directOnly: boolean;
  /** Minimum expected daily maximum temperature at the destination (°C). */
  minTemperatureC?: number;
  passengers: number;
  /**
   * Weekdays, departure / arrival times and night arrivals from an intelligent
   * search ("odlet v pátek po 16:00"). Times of price-only offers are unknown →
   * such offers are "uncertain", never a confirmed match. Optional (older rules lack it).
   */
  schedule?: Omit<ScheduleConstraints, "latestReturn">;
};

export type ExactFlightTarget = {
  offerId: string;
  /** Flight identity (segments); undefined for price-only offers. */
  signature?: string;
  snapshot: CatalogueOffer;
};

export type EurotripTarget = {
  eurotripId: string;
  title?: string;
};

export type WatchRuleSource = { type: "favourite-migration" | "trip-detail" | "search" | "saved-search" | "manual"; ref?: string };

type RuleBase = {
  id: string;
  title: string;
  /** True while the title is generated from the criteria; a title the user typed is never overwritten. */
  titleAuto?: boolean;
  status: WatchStatus;
  endedReason?: "past" | "manual";
  criteria: WatchCriteria;
  /** Reference price for price-drop alerts (per person): at creation, then the price of the last alert. */
  baselinePriceCzk?: number;
  source?: WatchRuleSource;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt?: string;
};

export type ExactFlightRule = RuleBase & { kind: "exact-flight"; exact: ExactFlightTarget };
export type FlexibleRule = RuleBase & { kind: FlexibleKind };
export type EurotripRule = RuleBase & { kind: "eurotrip"; eurotrip: EurotripTarget };
export type WatchRule = ExactFlightRule | FlexibleRule | EurotripRule;

/**
 * - new-match: a new offer within a rule that has an explicit price limit
 * - target-reached: exact flight / Eurotrip reached the user's target
 * - price-drop: the SAME itinerary got meaningfully cheaper
 * - new-low: a new offer meaningfully below every earlier observation of that destination (enough history only)
 * - better-dates / better-connection: alternatives to a watched exact flight (or a better connection of a flexible match)
 */
export type WatchEventKind = "new-match" | "target-reached" | "price-drop" | "new-low" | "better-dates" | "better-connection";

/** Compact copy of the offer an event is about (stays readable after the offer expires). */
export type WatchOfferSummary = {
  offerId: string;
  origin: string;
  destinationCode: string;
  city: string;
  country: string;
  departDate: string;
  returnDate: string;
  nights: number;
  priceCzk: number;
  totalTripEstimateCzk?: number;
  direct: boolean;
  /** When the price was last actually observed by a scan or a search (offer.lastCheckedAt). */
  lastCheckedAt?: string;
  /** cached / live / estimated — catalogue prices are indicative, never a fresh airline check. */
  priceStatus?: string;
};

export type WatchEvent = {
  key: string;
  ruleId: string;
  kind: WatchEventKind;
  /** Per person: the price that triggered the alert. */
  priceCzk: number;
  /** Per person: the price it is compared with (baseline / watched flight). */
  previousPriceCzk?: number;
  /** The trip the alert is about (catalogue rules). */
  offer?: WatchOfferSummary;
  /** The Eurotrip the alert is about (Eurotrip rules). */
  eurotripId?: string;
  /** How many earlier observations the comparison is based on (new-low). */
  evidence?: { observations: number };
  createdAt: string;
  readAt?: string;
};

export type PricePoint = { at: string; priceCzk: number; offerId?: string };

/**
 * What a flexible rule has actually seen of one matching offer — the basis of
 * like-for-like comparisons (same itinerary got cheaper, new low for a
 * destination, better connection on the same route and dates).
 */
export type OfferObservation = {
  firstAt: string;
  lastAt: string;
  /** offer.lastCheckedAt of the last observation: an unchanged value = no new evidence (a mere reload). */
  checkedAt: string;
  /** Last observed comparable price per person. */
  priceCzk: number;
  /** Price a decrease of this itinerary is measured from (first observation, then the last alert). */
  refPriceCzk: number;
  minPriceCzk: number;
  /** "city|country" — like-for-like destination. */
  destination: string;
  /** "origin|destinationCode|depart|return". */
  route: string;
  signature?: string;
  stops?: number;
  durationMinutes?: number;
  /** What the prices are (flight fare or whole-trip estimate); missing = flight. Other bases are never compared. */
  basis?: BudgetKind;
};
export type WatchState = {
  version: 1;
  rules: WatchRule[];
  events: WatchEvent[];
  /** Every event key ever raised — prevents the same alert after reload or after it was deleted. */
  seenEventKeys: string[];
  /** Exact itinerary price history, per offer id. */
  offerHistory: Record<string, PricePoint[]>;
  /** Flexible best-price history, per rule id (best matching offer at each change — different itineraries). */
  ruleHistory: Record<string, PricePoint[]>;
  /** Per rule id → offer id: what flexible rules observed (like-for-like evidence). */
  ruleObservations: Record<string, Record<string, OfferObservation>>;
  /** One-time migrations already applied (ISO time). */
  migrations: { favouritesWatch?: string };
};

export const WATCH_LIMITS = { events: 100, seenKeys: 1000, historyPoints: 30, eventsPerRuleCheck: 5, observationsPerRule: 150 } as const;

export const DEFAULT_PRICE_DROP: PriceDropThreshold = { percent: 10, minCzk: 200 };

export const EMPTY_WATCH_STATE: WatchState = { version: 1, rules: [], events: [], seenEventKeys: [], offerHistory: {}, ruleHistory: {}, ruleObservations: {}, migrations: {} };

/** Destinations of a rule, legacy single destination included. */
export function destinationsOf(criteria: Pick<WatchCriteria, "destination" | "destinations">): WatchDestination[] {
  if (criteria.destinations && criteria.destinations.length > 0) return criteria.destinations;
  return criteria.destination ? [criteria.destination] : [];
}

/** Travel types of a rule, legacy holiday type included. */
export function travelTypesOf(criteria: Pick<WatchCriteria, "holidayType" | "travelTypes">): TravelType[] {
  if (criteria.travelTypes) return criteria.travelTypes;
  return criteria.holidayType && criteria.holidayType !== "any" ? [criteria.holidayType] : [];
}

export function defaultCriteria(patch: Partial<WatchCriteria> = {}): WatchCriteria {
  return {
    origins: [],
    holidayType: "any",
    scope: "world",
    dates: { mode: "any" },
    budgetKind: "flight",
    priceDrop: DEFAULT_PRICE_DROP,
    directOnly: false,
    passengers: 1,
    ...patch,
  };
}

/** Fields of a rule the user provides; ids, status and timestamps are added by `createRule`. */
type DraftBase = { title: string; titleAuto?: boolean; criteria: WatchCriteria; source?: WatchRuleSource; baselinePriceCzk?: number };
export type WatchRuleDraft =
  | (DraftBase & { kind: "exact-flight"; exact: ExactFlightTarget })
  | (DraftBase & { kind: FlexibleKind })
  | (DraftBase & { kind: "eurotrip"; eurotrip: EurotripTarget });

let counter = 0;
export function newRuleId(now: Date): string {
  counter = (counter + 1) % 1296;
  return `w-${now.getTime().toString(36)}-${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function createRule(draft: WatchRuleDraft, now: Date, id: string = newRuleId(now)): WatchRule {
  const iso = now.toISOString();
  const baseline = draft.baselinePriceCzk ?? (draft.kind === "exact-flight" ? draft.exact.snapshot.priceCzk : undefined);
  return { ...draft, id, status: "active", baselinePriceCzk: baseline, createdAt: iso, updatedAt: iso } as WatchRule;
}

// ── Dates & automatic end ────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

export function todayOf(now: Date): string {
  return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
}

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

/** Last departure date the rule can still match; undefined = open-ended. */
export function lastDepartureDate(rule: WatchRule): string | undefined {
  if (rule.kind === "exact-flight") return rule.exact.snapshot.departDate;
  const dates = rule.criteria.dates;
  switch (dates.mode) {
    case "exact":
      return dates.departDate;
    case "window":
    case "range":
      return dates.to;
    case "month":
      return lastDayOfMonth(dates.month);
    default:
      return undefined;
  }
}

/** A rule whose dates are in the past ends automatically (paused rules too). */
export function isPast(rule: WatchRule, now: Date): boolean {
  const last = lastDepartureDate(rule);
  return last !== undefined && last < todayOf(now);
}

export function withCurrentStatus(rule: WatchRule, now: Date): WatchRule {
  if (rule.status === "ended" || !isPast(rule, now)) return rule;
  return { ...rule, status: "ended", endedReason: "past", updatedAt: now.toISOString() };
}

// ── Stored data validation / migration ───────────────────────────────────────

const KINDS = new Set<WatchKind>(["exact-flight", "destination", "holiday", "opportunity", "eurotrip"]);
const STATUSES = new Set<WatchStatus>(["active", "paused", "ended"]);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function isRule(value: unknown): value is WatchRule {
  if (!isObject(value)) return false;
  if (typeof value.id !== "string" || typeof value.title !== "string" || !KINDS.has(value.kind as WatchKind) || !STATUSES.has(value.status as WatchStatus)) return false;
  if (!isObject(value.criteria) || !Array.isArray(value.criteria.origins) || !isObject(value.criteria.dates)) return false;
  if (value.kind === "exact-flight" && !(isObject(value.exact) && typeof value.exact.offerId === "string" && isObject(value.exact.snapshot))) return false;
  if (value.kind === "eurotrip" && !(isObject(value.eurotrip) && typeof value.eurotrip.eurotripId === "string")) return false;
  return true;
}

function isEvent(value: unknown): value is WatchEvent {
  return isObject(value) && typeof value.key === "string" && typeof value.ruleId === "string" && typeof value.kind === "string" && typeof value.priceCzk === "number";
}

const TRAVEL_TYPES = new Set<TravelType>(["sea", "city", "warm", "weekend"]);

/**
 * Fills fields added later with values that keep the saved meaning: no new
 * field ever widens what an old rule matches (missing destinations / travel
 * types / trip budget = the legacy fields still decide). Idempotent.
 */
function repairCriteria(criteria: WatchCriteria): WatchCriteria {
  const base = defaultCriteria();
  const repaired: WatchCriteria = {
    ...base,
    ...criteria,
    priceDrop: isObject(criteria.priceDrop) ? { ...DEFAULT_PRICE_DROP, ...criteria.priceDrop } : DEFAULT_PRICE_DROP,
    passengers: typeof criteria.passengers === "number" && criteria.passengers >= 1 ? Math.min(9, Math.round(criteria.passengers)) : 1,
  };
  if (criteria.destinations !== undefined) {
    const valid = Array.isArray(criteria.destinations) ? criteria.destinations.filter((d) => isObject(d) && typeof d.label === "string") : [];
    // A broken list never turns into "anywhere": fall back to the legacy single destination.
    if (valid.length > 0) repaired.destinations = valid;
    else delete repaired.destinations;
  }
  if (criteria.travelTypes !== undefined) {
    const valid = Array.isArray(criteria.travelTypes) ? criteria.travelTypes.filter((t) => TRAVEL_TYPES.has(t)) : [];
    if (valid.length > 0 || (Array.isArray(criteria.travelTypes) && criteria.travelTypes.length === 0)) repaired.travelTypes = valid;
    else delete repaired.travelTypes;
  }
  return repaired;
}

function historyRecord(value: unknown): Record<string, PricePoint[]> {
  if (!isObject(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, points]) => Array.isArray(points)) as Array<[string, PricePoint[]]>);
}

function observationsRecord(value: unknown): WatchState["ruleObservations"] {
  if (!isObject(value)) return {};
  const valid = (o: unknown): o is OfferObservation => isObject(o) && typeof o.priceCzk === "number" && typeof o.refPriceCzk === "number" && typeof o.destination === "string";
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, byOffer]) => isObject(byOffer))
      .map(([ruleId, byOffer]) => [ruleId, Object.fromEntries(Object.entries(byOffer as Record<string, unknown>).filter(([, o]) => valid(o))) as Record<string, OfferObservation>]),
  );
}

/**
 * Reads any stored value: version 1 is kept (broken rules/events are dropped,
 * missing fields repaired); unknown data gives undefined. The version stays 1:
 * every later field is optional and additive, so a stale tab running older
 * code still reads the data instead of discarding it.
 */
export function migrateWatchState(value: unknown): WatchState | undefined {
  if (!isObject(value) || value.version !== 1) return undefined;
  const rules = Array.isArray(value.rules) ? value.rules.filter(isRule).map((rule) => ({ ...rule, criteria: repairCriteria(rule.criteria) })) : [];
  const events = Array.isArray(value.events) ? value.events.filter(isEvent) : [];
  const seen = Array.isArray(value.seenEventKeys) ? value.seenEventKeys.filter((key): key is string => typeof key === "string") : [];
  const migrations = isObject(value.migrations) ? (value.migrations as WatchState["migrations"]) : {};
  return {
    version: 1,
    rules,
    events,
    seenEventKeys: seen,
    offerHistory: historyRecord(value.offerHistory),
    ruleHistory: historyRecord(value.ruleHistory),
    ruleObservations: observationsRecord(value.ruleObservations),
    migrations,
  };
}
