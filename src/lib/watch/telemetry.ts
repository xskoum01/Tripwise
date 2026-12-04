import type { WatchCheckResult } from "./matching";

/** Numbers-only summary of one watch check, reported by lib/telemetry/watchClient (no rule contents, no offers). */
export type WatchCheckReport = { rules: number; matchingOffers: number; events: number; durationMs: number };

export function watchCheckReport(result: WatchCheckResult, durationMs: number): WatchCheckReport {
  const matchingOffers = Object.values(result.matches).reduce((sum, match) => {
    if (match.kind === "flexible") return sum + match.matches.length;
    if (match.kind === "exact") return sum + (match.current ? 1 : 0);
    return sum + (match.snapshot ? 1 : 0);
  }, 0);
  return { rules: Object.keys(result.matches).length, matchingOffers, events: result.newEvents.length, durationMs: Math.max(0, Math.round(durationMs)) };
}
