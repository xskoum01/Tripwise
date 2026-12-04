import { addMonths, daysBetween, isIsoDate, monthsCovering } from "@/lib/eurotrip/dates";
import { formatCzk, formatDateCz, formatShortRange, monthLabel, nightsLabel, originGenitive } from "@/lib/format/czech";
import { ORIGIN_OPTIONS } from "@/lib/preferences/model";
import type { OriginAirport } from "@/lib/search/types";
import { WEEKEND_MAX_NIGHTS } from "./criteria";
import {
  DEFAULT_PRICE_DROP,
  ROLLING_MONTHS,
  WATCH_HORIZON_MONTHS,
  defaultCriteria,
  destinationsOf,
  todayOf,
  travelTypesOf,
  type FlexibleKind,
  type GeoScope,
  type TravelType,
  type WatchCriteria,
  type WatchDates,
  type WatchDestination,
  type WatchRuleDraft,
} from "./model";
import { destinationScopeConflicts, SCOPE_LABEL, SCOPE_PHRASE } from "./scope";

/**
 * The one "Nový hlídač" form for travel opportunities (destination, holiday
 * and opportunity rules in one): form state, validation, the criteria it
 * produces, the generated name and the summary sentence. Pure — the React
 * component only renders this state, so every rule is unit-tested here.
 */

export type PeriodMode = "rolling" | "month" | "range" | "long-term" | "legacy";

export type OpportunityForm = {
  origins: OriginAirport[];
  destinations: WatchDestination[];
  scope: GeoScope;
  /** Empty = "Jakýkoliv". */
  types: TravelType[];
  period: PeriodMode;
  month: string;
  from: string;
  to: string;
  /** Dates of a rule saved with an older period mode (departure window, exact dates), kept unless the user picks another period. */
  legacyDates?: Extract<WatchDates, { mode: "window" } | { mode: "exact" }>;
  minNights: string;
  maxNights: string;
  maxPrice: string;
  maxTrip: string;
  minTemp: string;
  directOnly: boolean;
  passengers: string;
  dropPercent: string;
  dropMinCzk: string;
  /** Search-derived strict weekend condition (shown as a removable note). */
  weekendOnly: boolean;
  name: string;
  /** True once the user typed a name — it is never replaced by the generated one again. */
  nameTouched: boolean;
};

export const TRAVEL_TYPE_OPTIONS: ReadonlyArray<{ id: TravelType; label: string; hint: string }> = [
  { id: "sea", label: "K moři", hint: "destinace u moře" },
  { id: "city", label: "Města", hint: "městské destinace" },
  { id: "warm", label: "Za teplem", hint: "podle klimatu, od 18 °C" },
  { id: "weekend", label: "Víkendy", hint: `1–${WEEKEND_MAX_NIGHTS} noci přes víkend` },
];

export const PERIOD_OPTIONS: ReadonlyArray<{ id: Exclude<PeriodMode, "legacy">; label: string }> = [
  { id: "rolling", label: `Kdykoliv v následujících ${ROLLING_MONTHS} měsících` },
  { id: "month", label: "V konkrétním měsíci" },
  { id: "range", label: "V období od – do" },
  { id: "long-term", label: "Dlouhodobě, bez omezení termínu" },
];

/** Non-binding length hints; applying one is an explicit click, nothing is filled automatically. */
export const NIGHT_SUGGESTIONS: ReadonlyArray<{ label: string; min: number; max: number }> = [
  { label: "Město", min: 2, max: 4 },
  { label: "Moře", min: 5, max: 10 },
  { label: "Daleké cesty", min: 10, max: 21 },
];

export const FORM_LIMITS = { nights: 90, priceCzk: 1_000_000, temp: { min: -30, max: 50 }, passengers: 9, dropPercent: { min: 1, max: 90 }, dropMinCzk: 100_000 } as const;

// ── Period options ───────────────────────────────────────────────────────────

/** Months a watch can target: this month and the next ones within the horizon. */
export function monthOptions(now: Date): Array<{ value: string; label: string }> {
  const today = todayOf(now);
  return monthsCovering({ from: today, to: addMonths(today, WATCH_HORIZON_MONTHS - 1) }).map((value) => ({ value, label: monthLabel(value) }));
}

export function periodBounds(now: Date): { from: string; to: string } {
  const today = todayOf(now);
  return { from: today, to: addMonths(today, WATCH_HORIZON_MONTHS) };
}

/** The rolling window as of `now` (for the hint under the option). */
export function rollingWindow(now: Date, months = ROLLING_MONTHS): { from: string; to: string } {
  const today = todayOf(now);
  return { from: today, to: addMonths(today, months) };
}

// ── Draft ↔ form ─────────────────────────────────────────────────────────────

const str = (value: number | undefined) => (value === undefined ? "" : String(value));
const ALL_ORIGINS = ORIGIN_OPTIONS.map((o) => o.code);

export function formFromDraft(draft: WatchRuleDraft, now: Date): OpportunityForm {
  const c = draft.criteria;
  const months = monthOptions(now);
  let period: PeriodMode = "rolling";
  let month = months[Math.min(1, months.length - 1)]?.value ?? "";
  let from = "";
  let to = "";
  let legacyDates: OpportunityForm["legacyDates"];
  switch (c.dates.mode) {
    case "any":
      period = "long-term";
      break;
    case "rolling":
      period = "rolling";
      break;
    case "month":
      period = "month";
      month = c.dates.month;
      break;
    case "range":
      period = "range";
      from = c.dates.from;
      to = c.dates.to;
      break;
    case "window":
    case "exact":
      period = "legacy";
      legacyDates = c.dates;
      break;
  }
  // A legacy whole-trip budget ("total") keeps its meaning as the trip budget field.
  const legacyTotal = c.budgetKind === "total" && c.targetPriceCzk !== undefined;
  return {
    // Legacy rules without airports meant "any supported airport": the same as all of them.
    origins: c.origins.length > 0 ? [...c.origins] : [...ALL_ORIGINS],
    destinations: [...destinationsOf(c)],
    scope: c.scope,
    types: [...travelTypesOf(c)],
    period,
    month,
    from,
    to,
    legacyDates,
    minNights: str(c.minNights),
    maxNights: str(c.maxNights),
    maxPrice: legacyTotal ? "" : str(c.targetPriceCzk),
    maxTrip: legacyTotal ? str(c.targetPriceCzk) : str(c.maxTripCzk),
    minTemp: str(c.minTemperatureC),
    directOnly: c.directOnly,
    passengers: String(c.passengers),
    dropPercent: String(c.priceDrop.percent),
    dropMinCzk: String(c.priceDrop.minCzk),
    weekendOnly: Boolean(c.weekendOnly),
    name: draft.titleAuto ? "" : draft.title,
    nameTouched: !draft.titleAuto && draft.title.trim() !== "",
  };
}

// ── Validation & criteria ────────────────────────────────────────────────────

export type FormField = "origins" | "destinations" | "scope" | "types" | "period" | "nights" | "maxPrice" | "maxTrip" | "minTemp" | "passengers" | "drop";
export type FormErrors = Partial<Record<FormField, string>>;

type Parsed = { value?: number; error?: boolean };

/** "" → no value; otherwise a whole number (spaces allowed: "12 000"). */
function parseWhole(raw: string, { min, max, allowNegative = false }: { min: number; max: number; allowNegative?: boolean }): Parsed {
  const text = raw.replace(/\s/g, "");
  if (text === "") return {};
  if (!(allowNegative ? /^-?\d+$/ : /^\d+$/).test(text)) return { error: true };
  const value = Number(text);
  return value < min || value > max ? { error: true } : { value };
}

export type FormResult = {
  /** Criteria from the valid fields (invalid fields are left out) — used for the live name and summary. */
  criteria: WatchCriteria;
  errors: FormErrors;
  /** Destinations that can never lie in the chosen region. */
  conflicts: WatchDestination[];
  valid: boolean;
};

function datesOf(form: OpportunityForm, now: Date, errors: FormErrors, minNights: number | undefined): WatchDates {
  const bounds = periodBounds(now);
  switch (form.period) {
    case "rolling":
      return { mode: "rolling", months: ROLLING_MONTHS };
    case "long-term":
      return { mode: "any" };
    case "legacy":
      return form.legacyDates ?? { mode: "rolling", months: ROLLING_MONTHS };
    case "month": {
      if (!monthOptions(now).some((m) => m.value === form.month)) {
        errors.period = form.month && form.month < todayOf(now).slice(0, 7) ? "Tento měsíc už je za námi — vyber jiný." : "Vyber měsíc.";
        return { mode: "rolling", months: ROLLING_MONTHS };
      }
      return { mode: "month", month: form.month };
    }
    case "range": {
      if (!isIsoDate(form.from) || !isIsoDate(form.to)) errors.period = "Vyplň nejdřívější odlet i nejpozdější návrat.";
      else if (form.from < bounds.from) errors.period = "Nejdřívější odlet nemůže být v minulosti.";
      else if (form.to <= form.from) errors.period = "Návrat musí být později než odlet.";
      else if (form.to > bounds.to) errors.period = `Hlídat umíme nejvýš do ${formatDateCz(bounds.to)}.`;
      else if (minNights !== undefined && daysBetween(form.from, form.to) < minNights) errors.period = `Do období se nevejde ani nejkratší pobyt (${nightsLabel(minNights)}).`;
      if (errors.period) return { mode: "rolling", months: ROLLING_MONTHS };
      return { mode: "range", from: form.from, to: form.to };
    }
  }
}

/**
 * Validates the form and builds the rule criteria. Every independent
 * criterion is AND; values within one (airports, destinations, types) OR.
 * Fields the user left empty add no restriction.
 */
export function evaluateForm(form: OpportunityForm, now: Date, base?: WatchCriteria): FormResult {
  const errors: FormErrors = {};
  if (form.origins.length === 0) errors.origins = "Vyber aspoň jedno letiště, odkud můžeš letět.";

  const minN = parseWhole(form.minNights, { min: 1, max: FORM_LIMITS.nights });
  const maxN = parseWhole(form.maxNights, { min: 1, max: FORM_LIMITS.nights });
  if (minN.error || maxN.error) errors.nights = `Počet nocí zadej jako celé číslo od 1 do ${FORM_LIMITS.nights}.`;
  else if (minN.value !== undefined && maxN.value !== undefined && minN.value > maxN.value) errors.nights = "Nejméně nocí nemůže být víc než nejvíce nocí.";
  const minNights = errors.nights ? undefined : minN.value;
  const maxNights = errors.nights ? undefined : maxN.value;

  if (form.types.length === 1 && form.types[0] === "weekend" && minNights !== undefined && minNights > WEEKEND_MAX_NIGHTS) {
    errors.types = `Víkendy jsou výlety na 1–${WEEKEND_MAX_NIGHTS} noci, ale nejméně nocí máš ${minNights}. Uprav délku pobytu nebo přidej jiný typ cesty.`;
  }

  const price = parseWhole(form.maxPrice, { min: 1, max: FORM_LIMITS.priceCzk });
  if (price.error) errors.maxPrice = "Cenu zadej jako kladné celé číslo v Kč.";
  const trip = parseWhole(form.maxTrip, { min: 1, max: FORM_LIMITS.priceCzk });
  if (trip.error) errors.maxTrip = "Rozpočet zadej jako kladné celé číslo v Kč.";
  const temp = parseWhole(form.minTemp, { min: FORM_LIMITS.temp.min, max: FORM_LIMITS.temp.max, allowNegative: true });
  if (temp.error) errors.minTemp = `Teplotu zadej jako celé číslo od ${FORM_LIMITS.temp.min} do ${FORM_LIMITS.temp.max} °C.`;
  const pax = parseWhole(form.passengers, { min: 1, max: FORM_LIMITS.passengers });
  if (pax.error || pax.value === undefined) errors.passengers = `Počet cestujících: 1–${FORM_LIMITS.passengers}.`;
  const pct = parseWhole(form.dropPercent, { min: FORM_LIMITS.dropPercent.min, max: FORM_LIMITS.dropPercent.max });
  const czk = parseWhole(form.dropMinCzk, { min: 0, max: FORM_LIMITS.dropMinCzk });
  if (pct.error || czk.error || pct.value === undefined || czk.value === undefined) errors.drop = "Práh zlevnění: 1–90 % a 0–100 000 Kč.";

  const dates = datesOf(form, now, errors, minNights);

  const conflicts = destinationScopeConflicts(form.destinations, form.scope);
  if (conflicts.length > 0) {
    const names = conflicts.map((d) => d.label).join(", ");
    errors.scope = `${names} neleží v oblasti ${SCOPE_LABEL[form.scope]}. Změň oblast, nebo destinaci odeber.`;
  }

  const criteria = defaultCriteria({
    origins: [...form.origins],
    returnAirports: base?.returnAirports,
    destinations: form.destinations.length > 0 ? [...form.destinations] : undefined,
    holidayType: "any",
    travelTypes: [...form.types],
    weekendOnly: form.weekendOnly || undefined,
    scope: form.scope,
    dates,
    minNights,
    maxNights,
    targetPriceCzk: price.error ? undefined : price.value,
    budgetKind: "flight",
    maxTripCzk: trip.error ? undefined : trip.value,
    directOnly: form.directOnly,
    minTemperatureC: temp.error ? undefined : temp.value,
    passengers: pax.value ?? 1,
    priceDrop: errors.drop ? DEFAULT_PRICE_DROP : { percent: pct.value as number, minCzk: czk.value as number },
  });
  return { criteria, errors, conflicts, valid: Object.keys(errors).length === 0 };
}

/** Internal kind kept for backward compatibility (cards, migration); the form is the same for all three. */
export function kindOf(criteria: WatchCriteria): FlexibleKind {
  if (destinationsOf(criteria).length > 0) return "destination";
  if (travelTypesOf(criteria).length > 0 || criteria.dates.mode !== "any") return "holiday";
  return "opportunity";
}

/** The rule draft to save (the generated name unless the user typed one). */
export function draftFromForm(form: OpportunityForm, now: Date, base?: WatchRuleDraft): { draft?: WatchRuleDraft; result: FormResult } {
  const result = evaluateForm(form, now, base?.criteria);
  if (!result.valid) return { result };
  const typed = form.nameTouched && form.name.trim() !== "";
  const title = typed ? form.name.trim().slice(0, 80) : autoName(result.criteria);
  return {
    result,
    draft: { kind: kindOf(result.criteria), title, titleAuto: !typed, criteria: result.criteria, source: base?.source ?? { type: "manual" }, baselinePriceCzk: base?.baselinePriceCzk },
  };
}

// ── Generated name ───────────────────────────────────────────────────────────

const MONTH_IN = ["v lednu", "v únoru", "v březnu", "v dubnu", "v květnu", "v červnu", "v červenci", "v srpnu", "v září", "v říjnu", "v listopadu", "v prosinci"];
const MONTH_GENITIVE = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
const SUMMER = new Set([6, 7, 8]);
const WINTER = new Set([12, 1, 2]);

function monthsOfDates(dates: WatchDates): number[] | undefined {
  switch (dates.mode) {
    case "month":
      return [Number(dates.month.slice(5, 7))];
    case "range":
    case "window":
      return monthsCovering({ from: dates.from, to: dates.to }).map((m) => Number(m.slice(5, 7)));
    default:
      return undefined;
  }
}

function season(dates: WatchDates): "summer" | "winter" | undefined {
  const months = monthsOfDates(dates);
  if (!months || months.length === 0) return undefined;
  if (months.every((m) => SUMMER.has(m))) return "summer";
  if (months.every((m) => WINTER.has(m))) return "winter";
  return undefined;
}

/** "v červnu", "v létě", "1. 6.–15. 6." — empty for rolling / long-term. */
function periodShort(dates: WatchDates): string {
  switch (dates.mode) {
    case "month":
      return MONTH_IN[Number(dates.month.slice(5, 7)) - 1];
    case "range":
    case "window": {
      const s = season(dates);
      if (s === "summer") return "v létě";
      if (s === "winter") return "v zimě";
      return formatShortRange(dates.from, dates.to);
    }
    case "exact":
      return formatShortRange(dates.departDate, dates.returnDate);
    default:
      return "";
  }
}

const join = (...parts: Array<string | undefined | false>) => parts.filter((p): p is string => Boolean(p && p.trim())).join(" ");
const capitalize = (text: string) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

const TYPE_WORD: Record<TravelType, string> = { sea: "k moři", city: "do měst", warm: "za teplem", weekend: "na víkend" };

/**
 * Czech name from the criteria, e.g. "Barcelona v červnu", "Levné lety z
 * Pardubic do 2 000 Kč", "Letní dovolená u moře", "Srí Lanka do 12 000 Kč",
 * "Exotika do 15 000 Kč", "Levné eurovíkendy", "Za teplem v zimě",
 * "Výhodné cestovní příležitosti".
 */
export function autoName(c: WatchCriteria): string {
  const destinations = destinationsOf(c);
  const types = travelTypesOf(c);
  const period = periodShort(c.dates);
  const s = season(c.dates);
  const price = c.targetPriceCzk !== undefined && c.budgetKind === "flight" ? `do ${formatCzk(c.targetPriceCzk)}` : c.maxTripCzk !== undefined ? `za ${formatCzk(c.maxTripCzk)} celkem` : "";

  if (destinations.length > 0) {
    const names = destinations.length <= 2 ? destinations.map((d) => d.label.replace(/ \([A-Z]{3}\)$/, "")).join(" a ") : `${destinations[0].label} a další`;
    return capitalize(join(names, period, price));
  }
  if (types.length === 1) {
    const type = types[0];
    if (type === "sea") return capitalize(join(s === "summer" ? "Letní dovolená u moře" : join("Dovolená u moře", period), price));
    if (type === "warm") return capitalize(join("Za teplem", period, price));
    if (type === "city") return capitalize(join(c.scope === "europe" ? "Evropská města" : "Městské výlety", period, price));
    if (type === "weekend") return capitalize(join(c.scope === "europe" ? "Levné eurovíkendy" : "Víkendové výlety", period, price));
  }
  if (types.length > 1) return capitalize(join(types.map((t) => TYPE_WORD[t]).join(" nebo "), period, price));
  if (c.scope === "exotic" || c.scope === "long-haul") return join("Exotika", period, price);
  if (c.scope !== "world") return join(SCOPE_LABEL[c.scope], period, price);
  if (c.origins.length === 1) return join(`Levné lety z ${originGenitive(c.origins[0])}`, period, price);
  if (period) return join("Výhodné letenky", period, price);
  return join("Výhodné cestovní příležitosti", price);
}

// ── Summary sentence ─────────────────────────────────────────────────────────

function listCz(items: string[], conjunction = "a"): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${conjunction} ${items[items.length - 1]}`;
}

function periodPhrase(dates: WatchDates): string {
  switch (dates.mode) {
    case "rolling":
      return `kdykoliv v příštích ${dates.months} měsících`;
    case "month": {
      const m = Number(dates.month.slice(5, 7));
      return `s odletem během ${MONTH_GENITIVE[m - 1]} ${dates.month.slice(0, 4)}`;
    }
    case "range":
      return `v období ${formatDateCz(dates.from)} – ${formatDateCz(dates.to)} (celá cesta)`;
    case "window":
      return `s odletem mezi ${formatDateCz(dates.from)} a ${formatDateCz(dates.to)}`;
    case "exact":
      return `v termínu ${formatShortRange(dates.departDate, dates.returnDate)}`;
    case "any":
      return "dlouhodobě, bez omezení termínu";
  }
}

function nightsPhrase(c: WatchCriteria): string | undefined {
  const { minNights: min, maxNights: max } = c;
  if (min === undefined && max === undefined) return undefined;
  if (min !== undefined && min === max) return `na ${nightsLabel(min)}`;
  if (min !== undefined && max !== undefined) return `na ${min}–${max} nocí`;
  if (min !== undefined) return `nejméně na ${nightsLabel(min)}`;
  return `nejvýše na ${nightsLabel(max as number)}`;
}

/**
 * One sentence of what the rule watches, from the validated criteria only —
 * nothing the user did not restrict is mentioned. E.g. "Hlídáme letenky z
 * Prahy a Vídně k moři s odletem během června 2027, na 5–10 nocí, do 3 000 Kč za osobu."
 */
export function summaryText(c: WatchCriteria): string {
  const destinations = destinationsOf(c);
  const types = travelTypesOf(c);
  let head = "Hlídáme letenky";
  if (c.origins.length > 0) head += ` z ${listCz(c.origins.map(originGenitive))}`;
  if (destinations.length > 0) head += ` směr ${listCz(destinations.map((d) => d.label), "nebo")}`;
  else if (c.scope !== "world") head += ` ${SCOPE_PHRASE[c.scope]}`;
  if (types.length > 0) head += ` ${listCz(types.map((t) => TYPE_WORD[t]), "nebo")}`;
  if (c.weekendOnly && !types.includes("weekend")) head += " přes víkend";
  head += ` ${periodPhrase(c.dates)}`;
  const tail: string[] = [];
  const nights = nightsPhrase(c);
  if (nights) tail.push(nights);
  if (c.targetPriceCzk !== undefined) tail.push(c.budgetKind === "total" ? `celý výlet do ${formatCzk(c.targetPriceCzk)} za osobu (odhad)` : `do ${formatCzk(c.targetPriceCzk)} za osobu`);
  if (c.maxTripCzk !== undefined) tail.push(`celý výlet do ${formatCzk(c.maxTripCzk)} za osobu (odhad)`);
  if (c.directOnly) tail.push("jen přímé lety");
  if (c.minTemperatureC !== undefined) tail.push(`s teplotou od ${c.minTemperatureC} °C`);
  return `${[head, ...tail].join(", ")}.`;
}

/** What raises an alert for this rule (shown under the summary). */
export function alertPolicyText(c: WatchCriteria): string {
  const pd = `${c.priceDrop.percent} % a ${formatCzk(c.priceDrop.minCzk)}`;
  if (c.targetPriceCzk !== undefined || c.maxTripCzk !== undefined) return `Upozorníme na každou novou nabídku v tvém limitu a na zlevnění stejného letu aspoň o ${pd}.`;
  return `Bez cenového limitu upozorníme jen na zlevnění stejného letu aspoň o ${pd}, na nejnižší cenu destinace (až budeme mít dost historie) a na lepší spojení za podobnou cenu.`;
}

// ── Blank form ───────────────────────────────────────────────────────────────

/** Criteria of a new rule: airports from preferences, next 3 months, at least 2 nights, nothing else restricted. */
export function blankCriteria(preferences: { defaultOrigins: OriginAirport[]; adults: number; preferDirect: boolean }): WatchCriteria {
  return defaultCriteria({
    origins: [...preferences.defaultOrigins],
    travelTypes: [],
    dates: { mode: "rolling", months: ROLLING_MONTHS },
    minNights: 2,
    directOnly: preferences.preferDirect,
    passengers: Math.max(1, Math.min(FORM_LIMITS.passengers, preferences.adults)),
  });
}
