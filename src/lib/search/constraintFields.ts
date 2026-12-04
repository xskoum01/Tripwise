import { SCHEDULE_FIELDS } from "./schedule";
import type { ClearableConstraint, TravelSearchRequest } from "./types";

/**
 * Which request fields each removable constraint (UI chip) owns. Pure and
 * client-safe: the engine uses it so a removed chip also beats advanced-filter
 * overrides and preference defaults, the search page uses it so re-applying a
 * filter brings that constraint back.
 */
export const CONSTRAINT_FIELDS: Record<ClearableConstraint, Array<keyof TravelSearchRequest>> = {
  budget: ["maxBudget", "budgetType", "budgetPartyTotal"],
  dates: ["dateFrom", "dateTo", "targetMonth", "datePrecision", "dateLabel", "latestReturn"],
  length: ["minNights", "maxNights"],
  destination: ["destinationMode", "destinationCodes", "destinationAreaId", "destinationAreaLabel", "exploreScope"],
  origins: ["origins"],
  weather: ["minTemperatureC", "weatherPreference"],
  direct: ["directOnly"],
  stops: ["maxStops"],
  early: ["avoidEarlyFlights"],
  travellers: ["adults"],
  schedule: [...SCHEDULE_FIELDS],
};

/** Overrides without the fields of cleared constraints (a removed chip stays removed). */
export function withoutClearedFields(overrides: Partial<TravelSearchRequest>, cleared: readonly ClearableConstraint[]): Partial<TravelSearchRequest> {
  if (cleared.length === 0) return overrides;
  const dropped = new Set(cleared.flatMap((constraint) => CONSTRAINT_FIELDS[constraint]));
  return Object.fromEntries(Object.entries(overrides).filter(([key]) => !dropped.has(key as keyof TravelSearchRequest))) as Partial<TravelSearchRequest>;
}

/** Cleared constraints that the given overrides set again (the user re-applied a filter). */
export function reappliedConstraints(overrides: Partial<TravelSearchRequest>, cleared: readonly ClearableConstraint[]): ClearableConstraint[] {
  const set = new Set(Object.entries(overrides).filter(([, value]) => value !== undefined && value !== false).map(([key]) => key));
  return cleared.filter((constraint) => CONSTRAINT_FIELDS[constraint].some((field) => set.has(field)));
}
