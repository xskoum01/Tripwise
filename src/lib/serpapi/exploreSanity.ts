/**
 * Plausibility filter for Google Travel Explore items (pure).
 *
 * Region searches (verified on the Asia / North America probes, 2026-12-04)
 * return junk next to real fares: trips "departing" today at absurd prices
 * (Macao 105 767 Kč, Yekaterinburg 128 450 Kč). Rule, applied per response:
 *   1. departure sooner than `minLeadDays` (default 2) from now → dropped
 *      (only when `now` is known);
 *   2. price above `medianFactor` (default 3) × the median price of the same
 *      response → dropped (needs ≥ `minSample` priced items);
 *   3. price above the absolute cap `maxPriceCzk` (default 60 000) → dropped.
 * Items without a price are left to the normaliser (it skips them anyway).
 */

export type ExploreSanityOptions = {
  now?: Date;
  minLeadDays?: number;
  medianFactor?: number;
  maxPriceCzk?: number;
  minSample?: number;
};

export type ExploreSanityResult<T> = { kept: T[]; dropped: { tooSoon: number; implausiblePrice: number } };

type PricedItem = { start_date?: string; flight_price?: number };

const DAY_MS = 86400000;

export const DEFAULT_EXPLORE_SANITY = { minLeadDays: 2, medianFactor: 3, maxPriceCzk: 60000, minSample: 5 } as const;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function filterImplausibleExplore<T extends PricedItem>(items: T[], options: ExploreSanityOptions = {}): ExploreSanityResult<T> {
  const minLeadDays = options.minLeadDays ?? DEFAULT_EXPLORE_SANITY.minLeadDays;
  const medianFactor = options.medianFactor ?? DEFAULT_EXPLORE_SANITY.medianFactor;
  const maxPriceCzk = options.maxPriceCzk ?? DEFAULT_EXPLORE_SANITY.maxPriceCzk;
  const minSample = options.minSample ?? DEFAULT_EXPLORE_SANITY.minSample;
  const prices = items.map((item) => item.flight_price).filter((price): price is number => typeof price === "number" && price > 0);
  const relativeCap = prices.length >= minSample ? median(prices) * medianFactor : Infinity;
  const priceCap = Math.min(relativeCap, maxPriceCzk);
  const earliest = options.now ? new Date(Date.UTC(options.now.getUTCFullYear(), options.now.getUTCMonth(), options.now.getUTCDate()) + minLeadDays * DAY_MS).toISOString().slice(0, 10) : undefined;

  const dropped = { tooSoon: 0, implausiblePrice: 0 };
  const kept = items.filter((item) => {
    if (typeof item.flight_price !== "number") return true; // unpriced: the normaliser skips it anyway
    if (earliest && item.start_date && item.start_date < earliest) {
      dropped.tooSoon += 1;
      return false;
    }
    if (item.flight_price > priceCap) {
      dropped.implausiblePrice += 1;
      return false;
    }
    return true;
  });
  return { kept, dropped };
}
