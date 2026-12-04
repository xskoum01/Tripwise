import { createRule, withCurrentStatus, type WatchRule, type WatchRuleDraft, type WatchState, type WatchStatus } from "./model";

/**
 * Pure state transitions of the watch store (add / edit / pause / delete
 * rules, read events). Storage implementations only persist the results.
 */

export function addRule(state: WatchState, draft: WatchRuleDraft, now: Date): { state: WatchState; rule: WatchRule } {
  const rule = withCurrentStatus(createRule(draft, now), now);
  return { state: { ...state, rules: [rule, ...state.rules] }, rule };
}

/** Replaces title and criteria of a rule (kind and target stay). Edited dates can revive an ended rule. */
export function editRule(state: WatchState, id: string, draft: Pick<WatchRuleDraft, "title" | "criteria">, now: Date): WatchState {
  return {
    ...state,
    rules: state.rules.map((rule) => {
      if (rule.id !== id) return rule;
      const revived = rule.status === "ended" && rule.endedReason === "past" ? { status: "active" as const, endedReason: undefined } : {};
      return withCurrentStatus({ ...rule, ...revived, title: draft.title, criteria: draft.criteria, updatedAt: now.toISOString() }, now);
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

/** Deletes a rule, its events and its best-price history. Seen event keys stay (no repeated alerts). */
export function removeRule(state: WatchState, id: string): WatchState {
  const ruleHistory = { ...state.ruleHistory };
  delete ruleHistory[id];
  return { ...state, rules: state.rules.filter((rule) => rule.id !== id), events: state.events.filter((event) => event.ruleId !== id), ruleHistory };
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
