/**
 * Discovery step productivity (pure): what each paid discovery step returned,
 * and a conservative deferral of steps that repeatedly return (almost) nothing.
 *
 * Evidence (docs/SERPAPI.md, live 2026-12-03): Explore from BRQ listed 64
 * destinations but priced 1, PED priced 2 — while PRG / VIE priced 47 each.
 * Paying for such a step on every scan starves the long-haul rotation, which
 * only runs when the per-scan credit cap leaves room.
 *
 * Rules:
 * - a step is deferred only after MIN_PAID_RUNS consecutive *paid* runs with at
 *   most LOW_YIELD_OFFERS real offers each (never on a single bad scan, never
 *   on cached or failed runs, which say nothing about the route network);
 * - a deferred step still runs at least every EXPLORATION_INTERVAL_HOURS
 *   (minimum exploration: a new route or season can appear);
 * - one productive run resets it;
 * - explicit profile refreshes ignore deferral (the user asked for that step).
 * The per-scan credit cap is unchanged: deferral never increases spending.
 */

export type StepRun = {
  at: string;
  /** Credits charged by the step (0 = cached or not run by a paid provider). */
  charged: number;
  cacheHits: number;
  /** Real priced offers returned. */
  offers: number;
  added: number;
  updated: number;
  /** Destinations not in the active catalogue before the step. */
  newDestinations: number;
  status: "ok" | "partial" | "failed" | "skipped";
};

/** Step id → most recent runs (oldest first, bounded). Persisted in the catalogue state. */
export type StepYieldHistory = Record<string, StepRun[]>;

export const MAX_RUNS_PER_STEP = 6;
export const MIN_PAID_RUNS = 3;
export const LOW_YIELD_OFFERS = 1;
export const EXPLORATION_INTERVAL_HOURS = 72;

const HOUR_MS = 3_600_000;

export function recordStepRun(history: StepYieldHistory | undefined, stepId: string, run: StepRun): StepYieldHistory {
  const runs = [...(history?.[stepId] ?? []), run].slice(-MAX_RUNS_PER_STEP);
  return { ...(history ?? {}), [stepId]: runs };
}

/** The last MIN_PAID_RUNS paid, non-failed runs all returned at most LOW_YIELD_OFFERS offers. */
export function isPersistentlyUnproductive(runs: StepRun[] | undefined): boolean {
  const paid = (runs ?? []).filter((r) => r.charged > 0 && r.status !== "failed");
  if (paid.length < MIN_PAID_RUNS) return false;
  return paid.slice(-MIN_PAID_RUNS).every((r) => r.offers <= LOW_YIELD_OFFERS);
}

export type Deferral = { stepId: string; reason: string; nextRunAfter: string };

/** Whether a step is deferred now, and until when. */
export function deferralFor(stepId: string, runs: StepRun[] | undefined, now: Date): Deferral | undefined {
  if (!isPersistentlyUnproductive(runs)) return undefined;
  const lastPaid = [...(runs ?? [])].reverse().find((r) => r.charged > 0);
  if (!lastPaid) return undefined;
  const next = Date.parse(lastPaid.at) + EXPLORATION_INTERVAL_HOURS * HOUR_MS;
  if (now.getTime() >= next) return undefined;
  return {
    stepId,
    reason: `Odloženo: posledních ${MIN_PAID_RUNS} placených hledání vrátilo nejvýš ${LOW_YIELD_OFFERS} nabídku; znovu nejpozději za ${EXPLORATION_INTERVAL_HOURS} h od posledního.`,
    nextRunAfter: new Date(next).toISOString(),
  };
}

/**
 * Splits planned steps into those that run and those deferred (pure). Order is
 * kept, so the European-first / long-haul-last plan is unchanged; a deferred
 * step simply leaves its credit to the steps behind it.
 */
export function applyDeferrals<T extends { id: string }>(steps: T[], history: StepYieldHistory | undefined, now: Date): { run: T[]; deferred: Array<{ step: T; deferral: Deferral }> } {
  const run: T[] = [];
  const deferred: Array<{ step: T; deferral: Deferral }> = [];
  for (const step of steps) {
    const deferral = deferralFor(step.id, history?.[step.id], now);
    if (deferral) deferred.push({ step, deferral });
    else run.push(step);
  }
  return { run, deferred };
}

export type StepEfficiency = { stepId: string; runs: number; credits: number; offers: number; added: number; newDestinations: number; offersPerCredit?: number; newPerCredit?: number };

/** Per-step totals for coverage reporting (admin / audit). */
export function stepEfficiency(history: StepYieldHistory | undefined): StepEfficiency[] {
  return Object.entries(history ?? {}).map(([stepId, runs]) => {
    const credits = runs.reduce((s, r) => s + r.charged, 0);
    const offers = runs.reduce((s, r) => s + r.offers, 0);
    const added = runs.reduce((s, r) => s + r.added, 0);
    const newDestinations = runs.reduce((s, r) => s + r.newDestinations, 0);
    return { stepId, runs: runs.length, credits, offers, added, newDestinations, offersPerCredit: credits > 0 ? offers / credits : undefined, newPerCredit: credits > 0 ? added / credits : undefined };
  });
}
