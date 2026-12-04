"use client";

import { useCallback, useEffect, useMemo } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { favouritesStore } from "@/lib/favourites/favourites";
import { currentPreferences } from "@/lib/preferences/preferences";
import { createLocalStore } from "@/lib/storage/localStore";
import { runWatchCheck, type EurotripSnapshot } from "./matching";
import { reportWatchCheck } from "@/lib/telemetry/watchClient";
import { watchCheckReport, type WatchCheckReport } from "./telemetry";
import { migrateFavouriteWatches } from "./migration";
import { EMPTY_WATCH_STATE, migrateWatchState, type WatchRule, type WatchRuleDraft, type WatchState, type WatchStatus } from "./model";
import type { WatchRepository } from "./repository";
import { addRule, badgeCount, editRule, equivalentRule, exactRuleFor, markEventsRead, removeRule, setRuleStatus, type RuleEdit } from "./state";

/**
 * Browser storage of watch rules, alerts and price histories
 * (localStorage key `tripwise_watch`, version 1). Lives only in this browser:
 * checks run while Tripwise is open — there is no background monitoring.
 * Extension points (not implemented): a server-side `WatchRepository`, a
 * scheduled job running `runWatchCheck` over the stored catalogue, e-mail
 * delivery of `newEvents`, and feeding Eurotrip snapshots (`eurotrips`).
 */
export const WATCH_STORAGE_KEY = "tripwise_watch";

const watchStore = createLocalStore<unknown>(WATCH_STORAGE_KEY, EMPTY_WATCH_STATE, (value): value is unknown => migrateWatchState(value) !== undefined);

const read = (value: unknown): WatchState => migrateWatchState(value) ?? EMPTY_WATCH_STATE;

export const localWatchRepository: WatchRepository = {
  read: () => read(watchStore.get()),
  update(transition) {
    let next = EMPTY_WATCH_STATE;
    watchStore.set((current: unknown) => (next = transition(read(current))));
    return next;
  },
};

/** Moves favourites marked "Hlídat cenu" into exact-flight rules — once per browser. */
function ensureMigrated(repository: WatchRepository) {
  if (repository.read().migrations.favouritesWatch) return;
  const favourites = favouritesStore.get().items;
  repository.update((state) => migrateFavouriteWatches(state, favourites, new Date(), currentPreferences().adults));
}

function useWatchState(): WatchState {
  const raw = watchStore.useValue();
  const state = useMemo(() => read(raw), [raw]);
  useEffect(() => ensureMigrated(localWatchRepository), []);
  return state;
}

export function useWatch() {
  const state = useWatchState();
  const repo = localWatchRepository;
  return {
    state,
    add: useCallback((draft: WatchRuleDraft): WatchRule => {
      let created: WatchRule | undefined;
      repo.update((current) => {
        const result = addRule(current, draft, new Date());
        created = result.rule;
        return result.state;
      });
      return created as WatchRule;
    }, [repo]),
    edit: useCallback((id: string, draft: RuleEdit) => repo.update((s) => editRule(s, id, draft, new Date())), [repo]),
    setStatus: useCallback((id: string, status: WatchStatus) => repo.update((s) => setRuleStatus(s, id, status, new Date())), [repo]),
    remove: useCallback((id: string) => repo.update((s) => removeRule(s, id)), [repo]),
    markRead: useCallback((keys: string[] | "all") => repo.update((s) => markEventsRead(s, keys, new Date())), [repo]),
    exactRuleFor: useCallback((offerId: string) => exactRuleFor(state, offerId), [state]),
    equivalentRule: useCallback((draft: WatchRuleDraft) => equivalentRule(state, draft), [state]),
  };
}

export function useWatchBadge() {
  return badgeCount(useWatchState());
}

/**
 * Runs the matching engine whenever a new catalogue snapshot is available in
 * the page (no fetching here). Results land in the watch store.
 */
export function useWatchCheck(offers: CatalogueOffer[] | undefined, options: { eurotrips?: EurotripSnapshot[] } = {}) {
  const eurotripsKey = JSON.stringify(options.eurotrips ?? []);
  useEffect(() => {
    if (!offers) return;
    ensureMigrated(localWatchRepository);
    const eurotrips = JSON.parse(eurotripsKey) as EurotripSnapshot[];
    const snapshots = favouritesStore.get().items.map((item) => item.snapshot);
    let report: WatchCheckReport | undefined;
    localWatchRepository.update((state) => {
      const started = Date.now();
      const result = runWatchCheck({ state, offers, snapshots, eurotrips, now: new Date() });
      report = watchCheckReport(result, Date.now() - started);
      return result.state;
    });
    if (report) reportWatchCheck(report);
  }, [offers, eurotripsKey]);
}
