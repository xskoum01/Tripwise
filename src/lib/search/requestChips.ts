import { getDestinationProfile } from "@/lib/destinations/profiles";
import { formatCzk, formatShortRange, originName } from "@/lib/format/czech";
import { isRegionScope, REGION_SCOPES } from "./regionScopes";
import { describeConstraint, type ScheduleKey } from "./schedule";
import type { ClearableConstraint, TravelSearchRequest } from "./types";

/**
 * "Rozumím tomu takto:" — turns the parsed request into removable chips.
 * Pure and client-safe.
 */
export type RequestChip = { key: ClearableConstraint; kind: string; label: string };

const MODE_LABELS: Record<string, string> = { sea: "k moři", warm: "za teplem", cityBreak: "město" };

export function chipsForRequest(request: TravelSearchRequest): RequestChip[] {
  const chips: RequestChip[] = [];
  if (request.dateLabel) chips.push({ key: "dates", kind: "Termín", label: request.dateLabel });
  else if (request.dateFrom && request.dateTo) chips.push({ key: "dates", kind: "Termín", label: formatShortRange(request.dateFrom, request.dateTo) });

  if (request.latestReturn) chips.push({ key: "dates", kind: "Návrat", label: describeConstraint("latestReturn", request) });
  const schedule = (["departWeekdays", "returnWeekdays", "departAfter", "returnBy", "noNightArrival"] as ScheduleKey[]).filter((key) => (key.endsWith("Weekdays") ? Boolean((request[key] as number[] | undefined)?.length) : Boolean(request[key])));
  if (schedule.length > 0) {
    const soft = new Set(request.softConstraints ?? []);
    chips.push({ key: "schedule", kind: "Dny a časy", label: schedule.map((key) => `${describeConstraint(key, request)}${soft.has(key) ? " (přání)" : ""}`).join(", ") });
  }
  if (request.minNights !== undefined && request.maxNights !== undefined) {
    const label = request.minNights === request.maxNights ? `${request.minNights} nocí` : `${request.minNights}–${request.maxNights} nocí`;
    chips.push({ key: "length", kind: "Délka", label: label.replace(/^1 nocí$/, "1 noc") });
  }
  if (request.destinationCodes?.length) {
    const cities = [...new Set(request.destinationCodes.map((code) => getDestinationProfile(code).city))];
    chips.push({ key: "destination", kind: "Destinace", label: cities.join(", ") });
  } else if (request.destinationAreaLabel) {
    chips.push({ key: "destination", kind: "Destinace", label: request.destinationAreaLabel });
  } else if (isRegionScope(request.exploreScope)) {
    chips.push({ key: "destination", kind: "Oblast", label: REGION_SCOPES[request.exploreScope].label });
  }
  if (request.destinationMode !== "any" && !request.destinationCodes?.length) chips.push({ key: "destination", kind: "Typ", label: MODE_LABELS[request.destinationMode] ?? request.destinationMode });
  if (request.maxBudget !== undefined) {
    chips.push({ key: "budget", kind: "Rozpočet", label: `${formatCzk(request.maxBudget)} ${request.budgetType === "total" ? "za celý výlet" : "za letenku"}` });
  }
  if (request.origins.length > 0) chips.push({ key: "origins", kind: "Odlet", label: request.origins.map(originName).join(", ") });
  if (request.minTemperatureC !== undefined) chips.push({ key: "weather", kind: "Počasí", label: `od ${request.minTemperatureC} °C` });
  if (request.directOnly) chips.push({ key: "direct", kind: "Lety", label: "jen přímé" });
  else if (request.maxStops !== undefined) chips.push({ key: "stops", kind: "Lety", label: request.maxStops === 0 ? "jen přímé" : `max. ${request.maxStops} ${request.maxStops === 1 ? "přestup" : "přestupy"}` });
  if (request.avoidEarlyFlights) chips.push({ key: "early", kind: "Odlet", label: "ne brzy ráno" });
  if (request.adults !== undefined && request.adults > 1) chips.push({ key: "travellers", kind: "Cestující", label: `${request.adults} osoby, ceny na osobu` });
  return chips;
}
