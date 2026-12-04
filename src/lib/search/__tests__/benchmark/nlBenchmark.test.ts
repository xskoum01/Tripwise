import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildSearchRequest } from "@/lib/search/searchService";
import { BENCHMARK_NOW, NL_CASES } from "./nlCases";
import { evaluateCase, summarize, type CaseResult } from "./nlEvaluate";

/**
 * Natural-language intelligence benchmark (offline, zero provider requests):
 * parses every benchmark query exactly like /api/search does and scores the
 * normalized request. Set BENCHMARK_OUT=<file> to write the per-case report.
 *
 * Regression gate: no invented or wrong constraints, and at least the
 * recorded share of stated constraints applied or honestly reported.
 */

vi.mock("@/lib/weather/openMeteoService", () => ({ enrichWeather: async <T,>(trip: T) => trip }));

const results: CaseResult[] = [];

describe("NL intelligence benchmark", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(BENCHMARK_NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
    const out = process.env.BENCHMARK_OUT;
    if (out) writeFileSync(out, JSON.stringify({ summary: summarize(results), results }, null, 2));
  });

  it("has at least 40 reproducible queries", () => {
    expect(NL_CASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(NL_CASES.map((c) => c.id)).size).toBe(NL_CASES.length);
  });

  for (const testCase of NL_CASES) {
    it(`${testCase.id}: ${testCase.query}`, () => {
      results.push(evaluateCase(testCase, buildSearchRequest({ wish: testCase.query })));
    });
  }

  it("meets the recorded quality floor", () => {
    const summary = summarize(results);
    const wrong = results.filter((r) => r.status === "incorrect").map((r) => `${r.id}: ${r.fields.filter((f) => f.status === "wrong").map((f) => `${f.key}=${JSON.stringify(f.actual)}`).join(", ")}`);
    expect(wrong).toEqual(NL_GATE.allowedIncorrect);
    expect(summary.explicitConstraintSatisfaction).toBeGreaterThanOrEqual(NL_GATE.minSatisfaction);
  });
});

/** Raise the floor when the parser improves; never lower it to make a change pass. */
const NL_GATE: { allowedIncorrect: string[]; minSatisfaction: number } = {
  allowedIncorrect: [],
  minSatisfaction: 1,
};
