import type { TravelSearchRequest } from "@/lib/search/types";
import { UNSUPPORTED_LABELS, type UnsupportedKey } from "@/lib/search/wishConstraints";
import type { NlCase, NlExpect } from "./nlCases";

/**
 * Scores one parsed request against the expected normalized intent.
 *  - ok       the constraint is applied as stated
 *  - flagged  not applied, but the user is told (unsupportedConstraints) — allowed only for `orFlagged` keys
 *  - ignored  stated by the user, neither applied nor reported (silent ignore)
 *  - wrong    applied with a different value, or a constraint invented from nothing
 */
export type FieldStatus = "ok" | "flagged" | "ignored" | "wrong";
export type FieldResult = { key: keyof NlExpect; status: FieldStatus; expected: unknown; actual: unknown };
export type CaseResult = { id: string; query: string; scenario: string; style: string; status: "correct" | "partial" | "incorrect"; fields: FieldResult[] };

/** Which "Tohle zatím neumíme zohlednit" labels honestly cover an expectation. */
const FLAG_KEYS: Partial<Record<keyof NlExpect, UnsupportedKey[]>> = {
  departWeekday: ["weekday"],
  returnWeekday: ["weekday", "returnBy"],
  returnBy: ["returnBy"],
  departAfter: ["departAfter"],
};

type Extended = TravelSearchRequest & { maxStops?: number; departWeekdays?: number[]; returnWeekdays?: number[]; departAfter?: string; returnBy?: string };

function sameSet(a: readonly string[] = [], b: readonly string[] = []): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function actualOf(req: Extended, key: keyof NlExpect): unknown {
  switch (key) {
    case "origins":
      return [...req.origins].sort();
    case "destinationArea":
      return req.destinationAreaLabel;
    case "nights":
      return req.minNights !== undefined && req.maxNights !== undefined ? [req.minNights, req.maxNights] : undefined;
    case "durationExplicit":
      return req.durationSource === "explicit";
    case "budget":
      return req.maxBudget;
    case "departWeekday":
      return req.departWeekdays;
    case "returnWeekday":
      return req.returnWeekdays;
    default:
      return (req as Record<string, unknown>)[key];
  }
}

function isDefaultBudget(req: TravelSearchRequest): boolean {
  // European default (7 000 Kč flight) or no limit for long-haul — nothing invented from the text.
  return req.maxBudget === undefined || (req.maxBudget === 7000 && (req.budgetType === undefined || req.budgetType === "flight"));
}

function matches(req: Extended, key: keyof NlExpect, expected: unknown): boolean {
  const actual = actualOf(req, key);
  switch (key) {
    case "origins":
      return sameSet(actual as string[], expected as string[]);
    case "destinationCodes":
      return (expected as string[]).every((code) => req.destinationCodes?.includes(code));
    case "nights":
      return Array.isArray(actual) && actual[0] === (expected as number[])[0] && actual[1] === (expected as number[])[1];
    case "budget":
      return expected === "default" ? isDefaultBudget(req) : actual === expected;
    case "departWeekday":
    case "returnWeekday":
      return Array.isArray(actual) && actual.includes(expected as number);
    default:
      return actual === expected;
  }
}

function flagged(req: TravelSearchRequest, key: keyof NlExpect): boolean {
  const keys = FLAG_KEYS[key] ?? [];
  return keys.some((k) => (req.unsupportedConstraints ?? []).includes(UNSUPPORTED_LABELS[k]));
}

/** True when the request carries a value for the key at all (vs. the untouched default). */
function applied(req: Extended, key: keyof NlExpect): boolean {
  const actual = actualOf(req, key);
  if (key === "budget") return !isDefaultBudget(req);
  if (key === "directOnly" || key === "avoidEarlyFlights") return actual === true;
  if (key === "destinationMode") return actual !== "any";
  if (key === "durationExplicit") return actual === true;
  if (key === "intent") return actual !== "value";
  if (key === "origins") return !sameSet(actual as string[], ["PRG", "VIE"]);
  return actual !== undefined && !(Array.isArray(actual) && actual.length === 0);
}

export function evaluateCase(testCase: NlCase, request: TravelSearchRequest): CaseResult {
  const req = request as Extended;
  const fields: FieldResult[] = [];
  for (const [key, expected] of Object.entries(testCase.expect) as Array<[keyof NlExpect, unknown]>) {
    let status: FieldStatus;
    if (matches(req, key, expected)) status = "ok";
    else if (testCase.orFlagged?.includes(key) && flagged(req, key)) status = "flagged";
    else if (key === "budget" && expected === "default") status = "wrong"; // budget invented from other numbers
    else status = applied(req, key) ? "wrong" : "ignored";
    fields.push({ key, status, expected, actual: actualOf(req, key) });
  }
  const status = fields.some((f) => f.status === "wrong") ? "incorrect" : fields.every((f) => f.status === "ok" || f.status === "flagged") ? "correct" : "partial";
  return { id: testCase.id, query: testCase.query, scenario: testCase.scenario, style: testCase.style, status, fields };
}

export type NlSummary = {
  cases: number;
  correct: number;
  partial: number;
  incorrect: number;
  fields: number;
  fieldsOk: number;
  fieldsFlagged: number;
  fieldsIgnored: number;
  fieldsWrong: number;
  /** Share of stated constraints that are applied or honestly reported. */
  explicitConstraintSatisfaction: number;
};

export function summarize(results: CaseResult[]): NlSummary {
  const all = results.flatMap((r) => r.fields);
  const count = (s: FieldStatus) => all.filter((f) => f.status === s).length;
  return {
    cases: results.length,
    correct: results.filter((r) => r.status === "correct").length,
    partial: results.filter((r) => r.status === "partial").length,
    incorrect: results.filter((r) => r.status === "incorrect").length,
    fields: all.length,
    fieldsOk: count("ok"),
    fieldsFlagged: count("flagged"),
    fieldsIgnored: count("ignored"),
    fieldsWrong: count("wrong"),
    explicitConstraintSatisfaction: Math.round(((count("ok") + count("flagged")) / Math.max(1, all.length)) * 1000) / 1000,
  };
}
