import { nightsLabel, originName } from "@/lib/format/czech";
import { AIRPORT_COST_PROFILES } from "@/lib/search/airports";
import { destinationCostProfile } from "@/lib/search/tripCost";
import type { CostLine, EurotripLeg, Stay } from "./types";

/**
 * Per-person cost estimate of a Eurotrip, on top of the existing trip-cost
 * profiles: all one-way tickets + getting to/from the home airport(s) +
 * airport transfers and accommodation at every stop. Food and entrance fees
 * are intentionally not estimated. Everything except the tickets is a rough estimate.
 */

export type EurotripCosts = { lines: CostLine[]; flightTotalCzk: number; estimatedTotalCzk: number };

function round10(value: number): number {
  return Math.round(value / 10) * 10;
}

export function estimateEurotripCosts(legs: EurotripLeg[], stays: Stay[], origin: string, returnAirport: string): EurotripCosts {
  const flightTotalCzk = legs.reduce((sum, leg) => sum + leg.priceCzk, 0);
  const lines: CostLine[] = [{ label: `Letenky (${legs.length} jednosměrné)`, valueCzk: flightTotalCzk, note: "součet orientačních cen na osobu" }];

  // Access profiles cover the way there and back; with another return airport take half of each.
  const access = (code: string) => AIRPORT_COST_PROFILES[code]?.accessCostCzk;
  const out = access(origin);
  const back = access(returnAirport);
  if (out !== undefined && back !== undefined) {
    const value = origin === returnAirport ? out : round10(out / 2 + back / 2);
    lines.push({ label: origin === returnAirport ? `Cesta na letiště ${originName(origin)} a zpět` : `Cesta na letiště ${originName(origin)} a z letiště ${originName(returnAirport)}`, valueCzk: value });
  }

  let transfers = 0;
  for (const stay of stays) {
    const profile = destinationCostProfile(stay.code, stay.country);
    transfers += profile.transferCostCzk;
    lines.push({ label: `Ubytování ${stay.city} (${nightsLabel(stay.nights)})`, valueCzk: round10(profile.nightlyAccommodationEstimateCzk * stay.nights), note: "hrubý odhad na osobu" });
  }
  if (stays.length > 0) lines.push({ label: "Transfery mezi letišti a městy", valueCzk: transfers, note: "odhad" });

  return { lines, flightTotalCzk, estimatedTotalCzk: lines.reduce((sum, line) => sum + line.valueCzk, 0) };
}
