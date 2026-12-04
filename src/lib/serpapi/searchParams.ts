import type { TravelSearchRequest } from "@/lib/search/types";

/**
 * Maps Tripwise requests to SerpApi parameters and reports what cannot be
 * expressed (pure, unit-tested).
 */

export const EUROPE_KGMID = "/m/02j9z";
export const BEACHES_INTEREST = "/m/0b3yr";
/** Google Travel Explore only offers the next 6 months. */
export const EXPLORE_MONTHS_AHEAD = 6;

export type ExploreDuration = { value: "1" | "2" | "3"; label: string; nights: [number, number] };

const DURATIONS: ExploreDuration[] = [
  { value: "1", label: "víkend", nights: [1, 4] },
  { value: "2", label: "týden", nights: [5, 10] },
  { value: "3", label: "dva týdny", nights: [11, 16] },
];

/** Closest Explore trip length to the requested nights. */
export function exploreDurationFor(minNights = 3, maxNights = 5): ExploreDuration {
  const mid = (minNights + maxNights) / 2;
  const centre = (d: ExploreDuration) => (d.nights[0] + d.nights[1]) / 2;
  return DURATIONS.reduce((best, d) => (Math.abs(centre(d) - mid) < Math.abs(centre(best) - mid) ? d : best));
}

/**
 * Explore bucket for a request: chosen from the *ideal* nights of the duration
 * policy (what we hope to find), falling back to the request range. This is a
 * provider parameter only — it never changes the request.
 */
export function exploreDurationForRequest(request: Pick<TravelSearchRequest, "minNights" | "maxNights" | "durationPolicy">): ExploreDuration {
  const [lo, hi] = request.durationPolicy?.ideal ?? [request.minNights ?? 3, request.maxNights ?? 5];
  return exploreDurationFor(lo, hi);
}

/** "0" = any of the next 6 months; otherwise the month number, or undefined when out of range. */
export function exploreMonthFor(request: Pick<TravelSearchRequest, "targetMonth" | "dateFrom" | "dateTo">, now: Date): { month: string; note?: string } {
  const months = new Set<string>();
  if (request.dateFrom && request.dateTo) {
    const cursor = new Date(`${request.dateFrom.slice(0, 7)}-01T00:00:00Z`);
    const end = new Date(`${request.dateTo.slice(0, 7)}-01T00:00:00Z`);
    while (cursor <= end && months.size < 13) {
      months.add(cursor.toISOString().slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  if (months.size > 1) return { month: "0", note: "Termín přes více měsíců hledáme v celém půlroce a pak filtrujeme." };
  const yearMonth = [...months][0];
  if (!yearMonth && request.targetMonth === undefined) return { month: "0" };

  const [y, m] = yearMonth ? yearMonth.split("-").map(Number) : [undefined, request.targetMonth!];
  const nowIndex = now.getUTCFullYear() * 12 + now.getUTCMonth();
  let targetIndex: number;
  if (y !== undefined) targetIndex = y * 12 + (m - 1);
  else {
    targetIndex = now.getUTCFullYear() * 12 + (m - 1);
    if (targetIndex < nowIndex) targetIndex += 12;
  }
  const ahead = targetIndex - nowIndex;
  if (ahead < 0 || ahead >= EXPLORE_MONTHS_AHEAD) {
    return { month: "", note: "Google Travel Explore umí hledat jen v nejbližších 6 měsících." };
  }
  return { month: String(m) };
}

/**
 * Exact round-trip dates — Google Flights needs concrete dates. Exact means a
 * wish like "od 10. do 20. června" (datePrecision "exact"), or a date pair
 * without precision whose span is itself an allowed trip length. A flexible
 * window ("nejdřív 1. 6., nejpozději 30. 6." for a 7-night stay) is not a
 * 29-night trip: it goes to the date finder instead.
 */
export function exactDatesOf(request: Pick<TravelSearchRequest, "dateFrom" | "dateTo" | "datePrecision" | "minNights" | "maxNights" | "latestReturn">): { outbound: string; inbound: string } | undefined {
  // With "Nejpozději zpět" the window ends at the return deadline (dateTo is then the last possible departure).
  const end = request.latestReturn ?? request.dateTo;
  if (!request.dateFrom || !end) return undefined;
  if (request.datePrecision && request.datePrecision !== "exact") return undefined;
  const nights = Math.round((new Date(`${end}T00:00:00Z`).getTime() - new Date(`${request.dateFrom}T00:00:00Z`).getTime()) / 86400000);
  if (nights < 1 || nights > 30) return undefined;
  if (request.datePrecision !== "exact" && ((request.minNights !== undefined && nights < request.minNights) || (request.maxNights !== undefined && nights > request.maxNights))) return undefined;
  return { outbound: request.dateFrom, inbound: end };
}

/** SerpApi `stops`: 1 = nonstop, 2 = max one connection, 3 = max two; undefined = any. */
export function serpStopsParam(request: { directOnly?: boolean; maxStops?: number }): { stops: string } | Record<string, never> {
  if (request.directOnly) return { stops: "1" };
  if (request.maxStops !== undefined && request.maxStops >= 0 && request.maxStops <= 2) return { stops: String(request.maxStops + 1) };
  return {};
}
