import { describe, expect, it } from "vitest";
import { applyDeferrals, deferralFor, isPersistentlyUnproductive, MAX_RUNS_PER_STEP, recordStepRun, stepEfficiency, type StepRun } from "../stepYield";

const run = (at: string, offers: number, charged = 1, status: StepRun["status"] = "ok"): StepRun => ({ at, charged, cacheHits: charged ? 0 : 1, offers, added: offers, updated: 0, newDestinations: 0, status });
const NOW = new Date("2026-12-06T12:00:00Z");

describe("discovery step yield", () => {
  it("never defers after one or two bad scans", () => {
    expect(isPersistentlyUnproductive([run("2026-12-05T00:00:00Z", 0)])).toBe(false);
    expect(isPersistentlyUnproductive([run("2026-12-05T00:00:00Z", 0), run("2026-12-05T12:00:00Z", 1)])).toBe(false);
  });

  it("defers after three consecutive paid runs with at most one offer", () => {
    const runs = [run("2026-12-05T00:00:00Z", 1), run("2026-12-05T12:00:00Z", 0), run("2026-12-06T00:00:00Z", 1)];
    expect(isPersistentlyUnproductive(runs)).toBe(true);
    expect(deferralFor("regional:BRQ", runs, NOW)).toMatchObject({ stepId: "regional:BRQ", nextRunAfter: "2026-12-09T00:00:00.000Z" });
  });

  it("cached and failed runs say nothing about the route network", () => {
    const runs = [run("2026-12-05T00:00:00Z", 0), run("2026-12-05T06:00:00Z", 0, 0), run("2026-12-05T12:00:00Z", 0, 1, "failed"), run("2026-12-06T00:00:00Z", 0)];
    expect(isPersistentlyUnproductive(runs)).toBe(false);
  });

  it("one productive run resets the deferral", () => {
    const runs = [run("2026-12-04T00:00:00Z", 0), run("2026-12-05T00:00:00Z", 0), run("2026-12-05T12:00:00Z", 0), run("2026-12-06T00:00:00Z", 12)];
    expect(deferralFor("regional:PED", runs, NOW)).toBeUndefined();
  });

  it("minimum exploration: a deferred step runs again 72 h after its last paid run", () => {
    const runs = [run("2026-12-02T00:00:00Z", 0), run("2026-12-02T12:00:00Z", 0), run("2026-12-03T00:00:00Z", 0)];
    expect(deferralFor("regional:BRQ", runs, NOW)).toBeUndefined();
  });

  it("keeps the plan order and only removes deferred steps", () => {
    const history = { b: [run("2026-12-05T00:00:00Z", 0), run("2026-12-05T12:00:00Z", 0), run("2026-12-06T00:00:00Z", 0)] };
    const { run: kept, deferred } = applyDeferrals([{ id: "a" }, { id: "b" }, { id: "c" }], history, NOW);
    expect(kept.map((s) => s.id)).toEqual(["a", "c"]);
    expect(deferred.map((d) => d.step.id)).toEqual(["b"]);
  });

  it("history is bounded per step and reports offers per credit", () => {
    let history = {};
    for (let i = 0; i < 10; i += 1) history = recordStepRun(history, "x", run(`2026-12-0${(i % 9) + 1}T00:00:00Z`, 2));
    expect((history as Record<string, StepRun[]>).x).toHaveLength(MAX_RUNS_PER_STEP);
    expect(stepEfficiency(history)[0]).toMatchObject({ credits: 6, offers: 12, offersPerCredit: 2 });
  });
});
