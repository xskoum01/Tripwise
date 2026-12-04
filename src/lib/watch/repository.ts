import { EMPTY_WATCH_STATE, type WatchState } from "./model";

/**
 * Storage boundary of the watch feature. The engine and state transitions
 * are pure; a repository only reads and persists `WatchState`. The browser
 * uses a localStorage implementation (store.ts); a future server-side job can
 * plug in another one (database, file) and reuse everything else.
 */
export interface WatchRepository {
  read(): WatchState;
  update(transition: (state: WatchState) => WatchState): WatchState;
}

/** In-memory repository (tests, server-side experiments). */
export function createMemoryWatchRepository(initial: WatchState = EMPTY_WATCH_STATE): WatchRepository {
  let state = initial;
  return {
    read: () => state,
    update(transition) {
      state = transition(state);
      return state;
    },
  };
}
