import { addDays, daysBetween, isIsoDate, maxDate, monthEnd, monthsCovering, todayIso } from "./dates";
import { HOME_AIRPORTS } from "./eligibility";
import { isEuropeanStop } from "./geo";
import type { EurotripSearchRequest } from "./types";

/**
 * Validation and clamping of the Eurotrip form (shared by the API and the
 * client form). Never trusts the browser: unknown airports are dropped,
 * numbers are clamped, dates must lie in the window the providers support.
 */

export type EurotripFormInput = {
  origins?: unknown;
  dateMode?: unknown; // "month" | "range"
  month?: unknown; // YYYY-MM
  dateFrom?: unknown;
  dateTo?: unknown;
  nightsMin?: unknown;
  nightsMax?: unknown;
  destinations?: unknown;
  flightBudget?: unknown;
  returnTo?: unknown;
  requiredDestination?: unknown;
  minNightsPerStop?: unknown;
  preferDirect?: unknown;
};

export type ParseResult = { ok: true; request: EurotripSearchRequest } | { ok: false; error: string };

/** Google Travel Explore only looks ~6 months ahead. */
export const SEARCH_HORIZON_DAYS = 180;
export const MIN_DAYS_AHEAD = 2;
export const NIGHTS_LIMITS = { min: 3, max: 21 } as const;

function num(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Months a flexible search can ask for: this month (if there are days left) and the next five. */
export function selectableMonths(now: Date): string[] {
  const today = todayIso(now);
  return monthsCovering({ from: addDays(today, MIN_DAYS_AHEAD), to: addDays(today, SEARCH_HORIZON_DAYS - 31) }).slice(0, 6);
}

export function parseEurotripRequest(input: EurotripFormInput, now: Date): ParseResult {
  const today = todayIso(now);
  const earliest = addDays(today, MIN_DAYS_AHEAD);
  const horizon = addDays(today, SEARCH_HORIZON_DAYS);

  const homes = new Set<string>(HOME_AIRPORTS);
  const origins = Array.isArray(input.origins)
    ? [...new Set(input.origins.filter((o): o is string => typeof o === "string").map((o) => o.trim().toUpperCase()))].filter((o) => homes.has(o)).slice(0, HOME_AIRPORTS.length)
    : [];
  if (origins.length === 0) return { ok: false, error: "Vyber aspoň jedno letiště odletu." };

  const destinations = num(input.destinations) === 3 ? 3 : 2;
  const minNightsPerStop = clamp(num(input.minNightsPerStop) ?? 2, 1, 7);
  let nightsMin = clamp(num(input.nightsMin) ?? 7, NIGHTS_LIMITS.min, NIGHTS_LIMITS.max);
  let nightsMax = clamp(num(input.nightsMax) ?? Math.max(nightsMin, 10), NIGHTS_LIMITS.min, NIGHTS_LIMITS.max);
  if (nightsMax < nightsMin) [nightsMin, nightsMax] = [nightsMax, nightsMin];
  const needed = destinations * minNightsPerStop;
  if (nightsMax < needed) return { ok: false, error: `Na ${destinations} destinace s aspoň ${minNightsPerStop} nocemi v každé potřebuješ alespoň ${needed} nocí.` };
  nightsMin = Math.max(nightsMin, needed);

  let departureWindow: { from: string; to: string };
  let latestReturn: string | undefined;
  if (input.dateMode === "range") {
    if (!isIsoDate(input.dateFrom) || !isIsoDate(input.dateTo)) return { ok: false, error: "Zadej platné datum od a do." };
    const from = maxDate(input.dateFrom, earliest);
    const to = input.dateTo;
    if (to > horizon) return { ok: false, error: "Ceny umíme hledat nejvýš zhruba 6 měsíců dopředu." };
    if (daysBetween(from, to) < nightsMin) return { ok: false, error: "Termín je kratší než nejkratší délka výletu." };
    departureWindow = { from, to: addDays(to, -nightsMin) };
    latestReturn = to;
  } else {
    const month = typeof input.month === "string" && /^\d{4}-\d{2}$/.test(input.month) ? input.month : undefined;
    if (!month || !selectableMonths(now).includes(month)) return { ok: false, error: "Vyber měsíc v nejbližším půlroce." };
    departureWindow = { from: maxDate(`${month}-01`, earliest), to: monthEnd(month) };
  }

  const budget = num(input.flightBudget);
  const required = typeof input.requiredDestination === "string" ? input.requiredDestination.trim().toUpperCase() : "";

  return {
    ok: true,
    request: {
      origins,
      departureWindow,
      latestReturn,
      nights: { min: nightsMin, max: nightsMax },
      destinations,
      maxFlightBudgetPerPerson: budget !== undefined && budget > 0 ? clamp(budget, 1000, 100000) : undefined,
      returnTo: input.returnTo === "any" ? "any" : "same",
      requiredDestination: /^[A-Z]{3}$/.test(required) && !homes.has(required) && isEuropeanStop(required) ? required : undefined,
      minNightsPerStop,
      preferDirect: input.preferDirect === true,
    },
  };
}
