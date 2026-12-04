import { airlineByName } from "@/lib/flights/carriers";
import { directionSignature } from "@/lib/flights/itinerarySignature";
import type { EurotripLeg } from "./types";

/**
 * What "Aktualizovat cenu" did for one leg (mirrors the round-trip refresh):
 *   confirmed     — the very same flight (route, date, time, flight numbers) was found; its price is updated
 *   not-confirmed — that flight was not among the results; the last known price is kept
 *   resolved      — the leg was price-only (no concrete flight yet); a concrete flight of the same
 *                   route and day was chosen — preferably the airline the overview named
 * A different flight is never presented as "the updated price" of a known one.
 */
export type LegRefreshStatus = "confirmed" | "not-confirmed" | "resolved";

export type LegMatch = { status: LegRefreshStatus; chosen?: EurotripLeg; alternatives: number };

function sameAirline(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ka = airlineByName(a)?.id ?? a.trim().toLowerCase();
  const kb = airlineByName(b)?.id ?? b.trim().toLowerCase();
  return ka === kb;
}

export function matchRefreshedLeg(leg: EurotripLeg, options: EurotripLeg[]): LegMatch {
  const candidates = options.filter((o) => o.from === leg.from && o.to === leg.to && o.date === leg.date && o.completeness === "complete");
  const known = directionSignature(leg.segments);
  if (leg.completeness === "complete" && known) {
    const same = candidates.find((o) => directionSignature(o.segments) === known);
    return same ? { status: "confirmed", chosen: same, alternatives: candidates.length - 1 } : { status: "not-confirmed", alternatives: candidates.length };
  }

  // Price-only: the overview named an airline (and stops) — only that airline's flights qualify.
  let pool = candidates;
  if (leg.airline && !/\+|,/.test(leg.airline)) pool = pool.filter((o) => (o.segments ?? []).every((s) => sameAirline(s.carrierName, leg.airline)));
  if (typeof leg.stops === "number") {
    const sameStops = pool.filter((o) => o.stops === leg.stops);
    if (sameStops.length > 0) pool = sameStops;
  }
  const chosen = [...pool].sort((a, b) => a.priceCzk - b.priceCzk)[0];
  return chosen ? { status: "resolved", chosen, alternatives: candidates.length - 1 } : { status: "not-confirmed", alternatives: candidates.length };
}
