"use client";

import { useCallback, useMemo } from "react";
import type { DestinationPhoto } from "@/lib/destinations/photos";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { createLocalStore } from "@/lib/storage/localStore";

/**
 * Favourite trips (Oblíbené) persisted in localStorage.
 *
 * Each entry keeps a snapshot of the offer at save time, so a favourite stays
 * viewable even after the offer expires from the catalogue. `priceAtSave` is
 * the baseline for "price since saved". `watch` marks trips shown in the
 * Hlídač letenek — there is no background monitoring: prices are refreshed
 * when the catalogue is refreshed or a search finds the same trip again.
 */
export type FavouriteTrip = {
  id: string;
  savedAt: string;
  priceAtSave: number;
  watch: boolean;
  snapshot: CatalogueOffer;
  photo?: DestinationPhoto;
};

type FavouritesState = { version: 1; items: FavouriteTrip[] };

function isState(value: unknown): value is FavouritesState {
  return typeof value === "object" && value !== null && (value as FavouritesState).version === 1 && Array.isArray((value as FavouritesState).items);
}

const EMPTY: FavouritesState = { version: 1, items: [] };
export const favouritesStore = createLocalStore<FavouritesState>("tripwise_favourites", EMPTY, isState);

export function useFavourites() {
  const state = favouritesStore.useValue();
  const ids = useMemo(() => new Set(state.items.map((item) => item.id)), [state.items]);

  const isFavourite = useCallback((id: string) => ids.has(id), [ids]);

  const add = useCallback((offer: CatalogueOffer, options: { photo?: DestinationPhoto; watch?: boolean } = {}) => {
    favouritesStore.set((current) => {
      const existing = current.items.find((item) => item.id === offer.id);
      if (existing) {
        return {
          ...current,
          items: current.items.map((item) => (item.id === offer.id ? { ...item, watch: options.watch ?? item.watch, snapshot: offer, photo: options.photo ?? item.photo } : item)),
        };
      }
      const entry: FavouriteTrip = {
        id: offer.id,
        savedAt: new Date().toISOString(),
        priceAtSave: offer.priceCzk,
        watch: options.watch ?? false,
        snapshot: offer,
        photo: options.photo,
      };
      return { ...current, items: [entry, ...current.items] };
    });
  }, []);

  const remove = useCallback((id: string) => {
    favouritesStore.set((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }));
  }, []);

  const toggle = useCallback(
    (offer: CatalogueOffer, photo?: DestinationPhoto) => {
      if (ids.has(offer.id)) remove(offer.id);
      else add(offer, { photo });
    },
    [ids, add, remove],
  );

  const setWatch = useCallback((id: string, watch: boolean) => {
    favouritesStore.set((current) => ({ ...current, items: current.items.map((item) => (item.id === id ? { ...item, watch } : item)) }));
  }, []);

  /** Refreshes stored snapshots with newer catalogue data (keeps priceAtSave). */
  const refreshSnapshots = useCallback((offers: CatalogueOffer[]) => {
    const byId = new Map(offers.map((offer) => [offer.id, offer] as const));
    favouritesStore.set((current) => ({
      ...current,
      items: current.items.map((item) => {
        const fresh = byId.get(item.id);
        return fresh && fresh.lastCheckedAt !== item.snapshot.lastCheckedAt ? { ...item, snapshot: fresh } : item;
      }),
    }));
  }, []);

  return { items: state.items, isFavourite, add, remove, toggle, setWatch, refreshSnapshots };
}
