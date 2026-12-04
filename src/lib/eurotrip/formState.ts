import { defaultDestinations, EUROTRIP_DEFAULTS, type EurotripDateMode, type EurotripStyle } from "./defaults";
import type { EurotripFormInput } from "./request";

/**
 * Client state of the Eurotrip form and its mapping to the request body.
 * Initial values come from the shared defaults table; the departure airports
 * default to the user's preferences (`origins: null`). Pure, client-safe.
 */
export type EurotripFormState = {
  /** null = the user's default airports from preferences. */
  origins: string[] | null;
  dateMode: EurotripDateMode;
  month: string;
  dateFrom: string;
  dateTo: string;
  nightsMin: number;
  nightsMax: number;
  destinationsMin: number;
  destinationsMax: number;
  requiredDestination: string;
  style: EurotripStyle;
  minNightsPerStop: number;
  preferDirect: boolean;
  /** Raw input; empty = no limit. */
  flightBudget: string;
};

export function initialEurotripForm(months: string[], maxDestinations: number): EurotripFormState {
  const destinations = defaultDestinations(maxDestinations);
  return {
    origins: null,
    dateMode: EUROTRIP_DEFAULTS.dateMode,
    month: months[Math.min(2, months.length - 1)] ?? "",
    dateFrom: "",
    dateTo: "",
    nightsMin: EUROTRIP_DEFAULTS.nights.min,
    nightsMax: EUROTRIP_DEFAULTS.nights.max,
    destinationsMin: destinations.min,
    destinationsMax: destinations.max,
    requiredDestination: "",
    style: EUROTRIP_DEFAULTS.style,
    minNightsPerStop: EUROTRIP_DEFAULTS.minNightsPerStop,
    preferDirect: EUROTRIP_DEFAULTS.preferDirect,
    flightBudget: "",
  };
}

/** A cleared number input is sent as "" — the validation reports it instead of using a default. */
const numberOrEmpty = (value: number): number | string => (Number.isFinite(value) ? value : "");

/** The request body for `/api/eurotrip/search` (validated again on the server). */
export function eurotripFormInput(state: EurotripFormState, defaultOrigins: string[]): EurotripFormInput & { origins: string[] } {
  return {
    origins: state.origins ?? defaultOrigins,
    dateMode: state.dateMode,
    month: state.dateMode === "month" ? state.month : undefined,
    dateFrom: state.dateMode === "range" ? state.dateFrom : undefined,
    dateTo: state.dateMode === "range" ? state.dateTo : undefined,
    nightsMin: numberOrEmpty(state.nightsMin),
    nightsMax: numberOrEmpty(state.nightsMax),
    destinationsMin: numberOrEmpty(state.destinationsMin),
    destinationsMax: numberOrEmpty(state.destinationsMax),
    requiredDestination: state.requiredDestination.trim() || undefined,
    style: state.style,
    minNightsPerStop: numberOrEmpty(state.minNightsPerStop),
    preferDirect: state.preferDirect,
    flightBudget: state.flightBudget.trim() === "" ? undefined : state.flightBudget.trim(),
  };
}
