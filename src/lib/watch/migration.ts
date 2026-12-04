import type { CatalogueOffer } from "@/lib/discovery/types";
import { exactFlightDraft } from "./drafts";
import { createRule, type PricePoint, type WatchState } from "./model";

/**
 * One-time migration of the old "Hlídat cenu" flag on favourites into
 * exact-flight rules. Idempotent: guarded by a migration marker *and* by a
 * deterministic rule id per favourite, so running it twice (or in two tabs)
 * never creates duplicates. Favourites themselves are only read — never
 * changed or deleted.
 */

/** The parts of a stored favourite the migration reads. */
export type WatchedFavourite = { id: string; savedAt: string; priceAtSave: number; watch: boolean; snapshot: CatalogueOffer };

export const migratedRuleId = (favouriteId: string) => `w-fav-${favouriteId}`;

export function migrateFavouriteWatches(state: WatchState, favourites: WatchedFavourite[], now: Date, adults = 1): WatchState {
  if (state.migrations.favouritesWatch) return state;
  const existingIds = new Set(state.rules.map((rule) => rule.id));
  const watchedOffers = new Set(state.rules.flatMap((rule) => (rule.kind === "exact-flight" ? [rule.exact.offerId] : [])));
  const offerHistory = { ...state.offerHistory };
  const added = favourites
    .filter((fav) => fav.watch && fav.snapshot && !watchedOffers.has(fav.id) && !existingIds.has(migratedRuleId(fav.id)))
    .map((fav) => {
      const draft = exactFlightDraft(fav.snapshot, { defaultOrigins: [], adults, preferDirect: false });
      const savedAt = Number.isFinite(Date.parse(fav.savedAt)) ? new Date(fav.savedAt) : now;
      if (!offerHistory[fav.id] && Number.isFinite(fav.priceAtSave)) {
        // The exact-itinerary history starts at the price the trip was saved for ("od uložení").
        offerHistory[fav.id] = [{ at: savedAt.toISOString(), priceCzk: fav.priceAtSave } satisfies PricePoint];
      }
      return createRule({ ...draft, source: { type: "favourite-migration", ref: fav.id }, baselinePriceCzk: fav.priceAtSave }, savedAt, migratedRuleId(fav.id));
    });
  return { ...state, rules: [...state.rules, ...added], offerHistory, migrations: { ...state.migrations, favouritesWatch: now.toISOString() } };
}
