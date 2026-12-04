import { createRule, withCurrentStatus, type WatchRule, type WatchRuleDraft, type WatchState, type WatchStatus } from "./model";

/**
 * Pure state transitions of the watch store (add / edit / pause / delete
 * rules, read events). Storage implementations only persist the results.
 */

/** Stable JSON (sorted keys and origin lists) so equal criteria compare equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).sort().join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function targetOf(rule: WatchRuleDraft): string {
  if (rule.kind === "exact-flight") return rule.exact.offerId;
  if (rule.kind === "eurotrip") return rule.eurotrip.eurotripId;
  return "";
}

/** A rule (not ended) that already watches exactly the same thing — the title does not matter. */
export function equivalentRule(state: WatchState, draft: WatchRuleDraft): WatchRule | undefined {
  const target = targetOf(draft);
  const criteria = canonical(draft.criteria);
  return state.rules.find((rule) => rule.status !== "ended" && rule.kind === draft.kind && targetOf(rule) === target && canonical(rule.criteria) === criteria);
}

/** Adds a rule unless an equivalent one exists — then the state is unchanged and that rule is returned. */
export function addRule(state: WatchState, draft: WatchRuleDraft, now: Date): { state: WatchState; rule: WatchRule; duplicate: boolean } {
  const existing = equivalentRule(state, draft);
  if (existing) return { state, rule: existing, duplicate: true };
  const rule = withCurrentStatus(createRule(draft, now), now);
  return { state: { ...state, rules: [rule, ...state.rules] }, rule, duplicate: false };
}

export type RuleEdit = Pick<WatchRuleDraft, "title" | "criteria"> & { titleAuto?: boolean; kind?: WatchRuleDraft["kind"] };

const FLEXIBLE = new Set(["destination", "holiday", "opportunity"]);

/**
 * Replaces title and criteria of a rule. The id, history, observations and
 * events stay; the target of an exact flight / Eurotrip never changes. A
 * flexible rule may change between its internal kinds (they share one form).
 * Edited dates can revive a rule that ended because its dates passed.
 */
export function editRule(state: WatchState, id: string, draft: RuleEdit, now: Date): WatchState {
  return {
    ...state,
    rules: state.rules.map((rule) => {
      if (rule.id !== id) return rule;
      const revived = rule.status === "ended" && rule.endedReason === "past" ? { status: "active" as const, endedReason: undefined } : {};
      const kind = draft.kind && FLEXIBLE.has(rule.kind) && FLEXIBLE.has(draft.kind) ? draft.kind : rule.kind;
      return withCurrentStatus({ ...rule, ...revived, kind, title: draft.title, titleAuto: draft.titleAuto ?? false, criteria: draft.criteria, updatedAt: now.toISOString() } as WatchRule, now);
    }),
  };
}

export function setRuleStatus(state: WatchState, id: string, status: WatchStatus, now: Date): WatchState {
  return {
    ...state,
    rules: state.rules.map((rule) =>
      rule.id === id ? withCurrentStatus({ ...rule, status, endedReason: status === "ended" ? "manual" : undefined, updatedAt: now.toISOString() }, now) : rule,
    ),
  };
}

/**
 * Deletes a rule (explicit user action only), its events, best-price history
 * and observations. Seen event keys stay (no repeated alerts); the exact
 * itinerary price history (per offer) stays too.
 */
export function removeRule(state: WatchState, id: string): WatchState {
  const ruleHistory = { ...state.ruleHistory };
  delete ruleHistory[id];
  const ruleObservations = { ...state.ruleObservations };
  delete ruleObservations[id];
  return { ...state, rules: state.rules.filter((rule) => rule.id !== id), events: state.events.filter((event) => event.ruleId !== id), ruleHistory, ruleObservations };
}

export function markEventsRead(state: WatchState, keys: string[] | "all", now: Date): WatchState {
  const wanted = keys === "all" ? undefined : new Set(keys);
  const at = now.toISOString();
  return { ...state, events: state.events.map((event) => (!event.readAt && (!wanted || wanted.has(event.key)) ? { ...event, readAt: at } : event)) };
}

export function unreadEvents(state: WatchState) {
  const active = new Set(state.rules.map((rule) => rule.id));
  return state.events.filter((event) => !event.readAt && active.has(event.ruleId));
}

/** Header badge: unread alerts, or the number of active rules when there are none. */
export function badgeCount(state: WatchState): { count: number; kind: "unread" | "active" } {
  const unread = unreadEvents(state).length;
  if (unread > 0) return { count: unread, kind: "unread" };
  return { count: state.rules.filter((rule) => rule.status === "active").length, kind: "active" };
}

/** Active exact-flight rule watching this offer id. */
export function exactRuleFor(state: WatchState, offerId: string): WatchRule | undefined {
  return state.rules.find((rule) => rule.kind === "exact-flight" && rule.exact.offerId === offerId && rule.status !== "ended");
}
