import { formatDayWithYear, monthLabel, originGenitive } from "@/lib/format/czech";
import { parseDestinations } from "@/lib/search/destinationParser";
import { addDays, addMonths, daysBetween, isIsoDate, maxDate, minDate, monthEnd, monthsCovering, todayIso } from "./dates";
import { EUROTRIP_DEFAULTS, EUROTRIP_LIMITS, EUROTRIP_STYLE_OPTIONS, supportedMaxDestinations, type EurotripStyle } from "./defaults";
import { HOME_AIRPORTS } from "./eligibility";
import { isEuropeanStop } from "./geo";
import type { DateWindow, EurotripSearchRequest } from "./types";

/**
 * Validation of the Eurotrip form, shared by the API and the client form (the
 * form shows the same messages before anything is sent). Never trusts the
 * browser: unknown airports are dropped, numbers must be inside the limits of
 * `defaults.ts`, dates must lie in the window the providers support. Nothing
 * is silently widened — an impossible combination is an error with a Czech
 * message.
 */

export type EurotripFormInput = {
  origins?: unknown;
  dateMode?: unknown; // "next3" | "month" | "range"
  month?: unknown; // YYYY-MM
  dateFrom?: unknown;
  dateTo?: unknown;
  nightsMin?: unknown;
  nightsMax?: unknown;
  destinationsMin?: unknown;
  destinationsMax?: unknown;
  /** Legacy (≤ 2026-12): an exact number of destinations — migrated to min = max. */
  destinations?: unknown;
  flightBudget?: unknown;
  requiredDestination?: unknown;
  minNightsPerStop?: unknown;
  preferDirect?: unknown;
  style?: unknown;
};

export type ParseOptions = {
  /** Supported maximum of destinations (from the credit cap); defaults to the default cap's value. */
  maxDestinations?: number;
};

export type ParseResult = { ok: true; request: EurotripSearchRequest } | { ok: false; error: string };

/** Google Travel Explore only looks ~6 months ahead. */
export const SEARCH_HORIZON_DAYS = 180;
export const MIN_DAYS_AHEAD = 2;
const DEFAULT_MAX_DESTINATIONS = supportedMaxDestinations(6);

function num(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

/** Integer in [min, max]; a missing value → fallback; anything else invalid → error message (never silently replaced). */
function intIn(value: unknown, fallback: number, min: number, max: number, what: string): number | string {
  if (value === undefined || value === null) return fallback;
  const n = num(value);
  if (n === undefined || !Number.isInteger(n) || n < min || n > max) return `${what} musí být celé číslo od ${min} do ${max}.`;
  return n;
}

/** Months a "V konkrétním měsíci" search can ask for: this month (if there are days left) and the next five. */
export function selectableMonths(now: Date): string[] {
  const today = todayIso(now);
  return monthsCovering({ from: addDays(today, MIN_DAYS_AHEAD), to: addDays(today, SEARCH_HORIZON_DAYS - 31) }).slice(0, 6);
}

/** "Kdykoliv v následujících 3 měsících" — rolling, from the earliest bookable day to the same day 3 months later. */
export function rollingWindow(now: Date): DateWindow {
  const today = todayIso(now);
  const to = minDate(addMonths(today, EUROTRIP_LIMITS.rollingMonths), addDays(today, SEARCH_HORIZON_DAYS));
  return { from: addDays(today, MIN_DAYS_AHEAD), to };
}

/** Bounds of the date inputs (earliest departure, latest return). */
export function dateBounds(now: Date): DateWindow {
  const today = todayIso(now);
  return { from: addDays(today, MIN_DAYS_AHEAD), to: addDays(today, SEARCH_HORIZON_DAYS) };
}

const HOMES = new Set<string>(HOME_AIRPORTS);

type RequiredResult = { code?: string; error?: string };

/** "Barcelona" / "Barcelonu" / "BCN" → a European stop code, via the search's destination parser. */
export function resolveRequiredDestination(value: unknown): RequiredResult {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return {};
  // An airport code as typed (legacy clients send "BCN"), otherwise a city name in any Czech form.
  const candidates = /^[A-Z]{3}$/.test(text) ? [text] : parseDestinations(text).codes;
  if (candidates.length === 0) return { error: `Destinaci „${text}“ neznáme. Zkus název evropského města, třeba Barcelona.` };
  if (candidates.every((code) => HOMES.has(code))) return { error: `${text} je letiště, ze kterého se odlétá — nemůže být zastávkou.` };
  const stop = candidates.find((code) => !HOMES.has(code) && isEuropeanStop(code));
  if (!stop) return { error: `Eurotrip skládáme z evropských měst — „${text}“ mezi ně nepatří.` };
  return { code: stop };
}

export function parseEurotripRequest(input: EurotripFormInput, now: Date, options: ParseOptions = {}): ParseResult {
  const bounds = dateBounds(now);
  const maxDestinations = Math.min(options.maxDestinations ?? DEFAULT_MAX_DESTINATIONS, EUROTRIP_LIMITS.destinations.max);

  const origins = Array.isArray(input.origins)
    ? [...new Set(input.origins.filter((o): o is string => typeof o === "string").map((o) => o.trim().toUpperCase()))].filter((o) => HOMES.has(o))
    : [];
  if (origins.length === 0) return { ok: false, error: "Vyber aspoň jedno letiště." };

  // ── Lengths ──
  const L = EUROTRIP_LIMITS;
  const nightsMin = intIn(input.nightsMin, EUROTRIP_DEFAULTS.nights.min, L.nights.min, L.nights.max, "Nejméně nocí");
  if (typeof nightsMin === "string") return { ok: false, error: nightsMin };
  const nightsMax = intIn(input.nightsMax, Math.max(nightsMin, EUROTRIP_DEFAULTS.nights.max), L.nights.min, L.nights.max, "Nejvíce nocí");
  if (typeof nightsMax === "string") return { ok: false, error: nightsMax };
  if (nightsMin > nightsMax) return { ok: false, error: "Nejméně nocí nemůže být víc než nejvíce nocí." };

  const legacyExact = num(input.destinations);
  const fallbackMin = legacyExact ?? EUROTRIP_DEFAULTS.destinations.min;
  const fallbackMax = legacyExact ?? Math.min(EUROTRIP_DEFAULTS.destinations.max, maxDestinations);
  const destMin = intIn(input.destinationsMin, fallbackMin, L.destinations.min, maxDestinations, "Nejméně destinací");
  if (typeof destMin === "string") return { ok: false, error: destMin };
  const destMax = intIn(input.destinationsMax, Math.max(destMin, fallbackMax), L.destinations.min, maxDestinations, "Nejvíce destinací");
  if (typeof destMax === "string") return { ok: false, error: destMax };
  if (destMin > destMax) return { ok: false, error: "Nejméně destinací nemůže být víc než nejvíce destinací." };

  const minNightsPerStop = intIn(input.minNightsPerStop, EUROTRIP_DEFAULTS.minNightsPerStop, L.minNightsPerStop.min, L.minNightsPerStop.max, "Nejméně nocí v každé destinaci");
  if (typeof minNightsPerStop === "string") return { ok: false, error: minNightsPerStop };
  const needed = destMax * minNightsPerStop;
  if (needed > nightsMax) {
    return {
      ok: false,
      error: `Na ${destMax} ${destMax <= 4 ? "destinace" : "destinací"} s aspoň ${minNightsPerStop} ${minNightsPerStop === 1 ? "nocí" : "nocemi"} v každé potřebuješ alespoň ${needed} nocí. Prodluž cestu, nebo sniž počet destinací či nocí v jedné destinaci.`,
    };
  }

  // ── Dates ──
  const mode = input.dateMode === "month" || input.dateMode === "range" ? input.dateMode : "next3";
  let departureWindow: DateWindow;
  let latestReturn: string;
  if (mode === "range") {
    if (!isIsoDate(input.dateFrom) || !isIsoDate(input.dateTo)) return { ok: false, error: "Zadej platné datum od a do." };
    if (input.dateFrom < bounds.from) return { ok: false, error: `Nejdřív umíme hledat odlety od ${formatDayWithYear(bounds.from)}.` };
    if (input.dateTo > bounds.to) return { ok: false, error: `Ceny umíme hledat zhruba půl roku dopředu — nejpozději do ${formatDayWithYear(bounds.to)}.` };
    if (daysBetween(input.dateFrom, input.dateTo) < nightsMin) return { ok: false, error: `Období od – do je kratší než nejkratší cesta (${nightsMin} nocí).` };
    departureWindow = { from: input.dateFrom, to: addDays(input.dateTo, -nightsMin) };
    latestReturn = input.dateTo;
  } else if (mode === "month") {
    const months = selectableMonths(now);
    const month = typeof input.month === "string" && /^\d{4}-\d{2}$/.test(input.month) ? input.month : undefined;
    if (!month || !months.includes(month)) return { ok: false, error: `Vyber měsíc mezi ${monthLabel(months[0])} a ${monthLabel(months[months.length - 1])}.` };
    // Departure in the chosen month; the trip may end in the next one (inside the provider horizon).
    latestReturn = minDate(addDays(monthEnd(month), nightsMax), bounds.to);
    departureWindow = { from: maxDate(`${month}-01`, bounds.from), to: minDate(monthEnd(month), addDays(latestReturn, -nightsMin)) };
  } else {
    const window = rollingWindow(now);
    departureWindow = { from: window.from, to: addDays(window.to, -nightsMin) };
    latestReturn = window.to;
  }
  if (departureWindow.from > departureWindow.to) return { ok: false, error: "Do zvoleného termínu se cesta s touto délkou nevejde." };

  // ── Optional ──
  let maxFlightBudgetPerPerson: number | undefined;
  if (input.flightBudget !== undefined && input.flightBudget !== null && input.flightBudget !== "") {
    const budget = num(input.flightBudget);
    if (budget === undefined || budget <= 0 || budget > L.budgetMaxCzk) return { ok: false, error: "Maximální cenu letenek zadej jako kladné číslo v Kč, nebo pole nech prázdné." };
    maxFlightBudgetPerPerson = Math.floor(budget);
  }

  const required = resolveRequiredDestination(input.requiredDestination);
  if (required.error) return { ok: false, error: required.error };

  const style = EUROTRIP_STYLE_OPTIONS.some((o) => o.id === input.style) ? (input.style as EurotripStyle) : EUROTRIP_DEFAULTS.style;

  return {
    ok: true,
    request: {
      origins,
      departureWindow,
      latestReturn,
      nights: { min: nightsMin, max: nightsMax },
      destinations: { min: destMin, max: destMax },
      maxFlightBudgetPerPerson,
      requiredDestination: required.code,
      minNightsPerStop,
      preferDirect: typeof input.preferDirect === "boolean" ? input.preferDirect : EUROTRIP_DEFAULTS.preferDirect,
      style,
    },
  };
}

function range(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`;
}

/** "Hledáme výhodnou cestu na 7–14 nocí přes 2–4 destinace z Prahy nebo Vídně." */
export function describeEurotripSearch(input: { nightsMin: number; nightsMax: number; destinationsMin: number; destinationsMax: number; origins: string[] }): string {
  const nights = `${range(input.nightsMin, input.nightsMax)} ${input.nightsMax === 1 ? "noc" : input.nightsMax <= 4 ? "noci" : "nocí"}`;
  const stops = `${range(input.destinationsMin, input.destinationsMax)} ${input.destinationsMax === 1 ? "destinaci" : input.destinationsMax <= 4 ? "destinace" : "destinací"}`;
  const names = input.origins.map(originGenitive);
  const from = names.length === 0 ? "" : names.length === 1 ? ` z ${names[0]}` : ` z ${names.slice(0, -1).join(", ")} nebo ${names[names.length - 1]}`;
  return `Hledáme výhodnou cestu na ${nights} přes ${stops}${from}.`;
}
