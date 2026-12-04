/**
 * Bounded rotation of long-haul discovery steps (pure).
 *
 * Worldwide coverage must never starve the European catalogue: every regular
 * step keeps its place and order at the front of the plan; long-haul steps
 * come last and at most `maxLongHaulSteps` of them per scan, least recently
 * scanned first (never scanned before anything else; ties prefer variety —
 * one step per profile before the same profile from another airport). The
 * scanner still stops paying when the per-scan credit cap is spent, so a
 * long-haul step only runs when European steps left room (cached or skipped).
 */

/** Step id → ISO time the step last ran (persisted in the catalogue state). */
export type StepHistory = Record<string, string>;

type RotatableStep = { id: string; longHaul?: boolean };

export function selectScanSteps<T extends RotatableStep>(steps: T[], options: { history?: StepHistory; maxLongHaulSteps?: number }): T[] {
  const regular = steps.filter((step) => !step.longHaul);
  const longHaul = steps.filter((step) => step.longHaul);
  const limit = options.maxLongHaulSteps ?? Infinity;
  if (limit <= 0 || longHaul.length === 0) return regular;

  const history = options.history ?? {};
  const profileOf = (step: T) => step.id.split(":")[0];
  const profiles = [...new Set(longHaul.map(profileOf))];
  // Position of the step within its profile (0 = first airport) — spreads a scan over profiles.
  const airportRank = (step: T) => longHaul.filter((s) => profileOf(s) === profileOf(step)).indexOf(step);
  const ranked = [...longHaul].sort(
    (a, b) =>
      (history[a.id] ?? "").localeCompare(history[b.id] ?? "") ||
      airportRank(a) - airportRank(b) ||
      profiles.indexOf(profileOf(a)) - profiles.indexOf(profileOf(b)),
  );
  return [...regular, ...ranked.slice(0, limit)];
}

/** Records the steps that actually ran (keeps the history small: only known step ids). */
export function recordStepRuns(history: StepHistory | undefined, stepIds: string[], at: Date): StepHistory {
  const next = { ...(history ?? {}) };
  for (const id of stepIds) next[id] = at.toISOString();
  return next;
}
