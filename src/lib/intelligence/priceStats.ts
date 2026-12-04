/**
 * Robust statistics for sparse price samples (pure). Median and quartiles
 * instead of means: one junk fare (Explore sometimes returns 100 000 Kč
 * same-day departures) must not move the reference price.
 */

export type PriceSummary = {
  count: number;
  min: number;
  p25: number;
  median: number;
  p75: number;
  max: number;
};

/** Linear-interpolated quantile of an ascending list (q in 0..1). */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const position = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function summarize(prices: number[]): PriceSummary | undefined {
  const sorted = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  return {
    count: sorted.length,
    min: sorted[0],
    p25: Math.round(quantile(sorted, 0.25)),
    median: Math.round(quantile(sorted, 0.5)),
    p75: Math.round(quantile(sorted, 0.75)),
    max: sorted[sorted.length - 1],
  };
}
