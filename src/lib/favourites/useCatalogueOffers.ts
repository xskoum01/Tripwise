"use client";

import { useEffect, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { CatalogueOffer } from "@/lib/discovery/types";

/**
 * Loads the current catalogue state of the given offer ids (including
 * expired-but-not-pruned offers) so favourites can show price changes.
 */
export function useCatalogueOffers(ids: string[]) {
  const key = [...ids].sort().join(",");
  const [state, setState] = useState<{ key: string; offers: Map<string, CatalogueOffer>; photos: PhotoMap; loaded: boolean }>({ key: "", offers: new Map(), photos: {}, loaded: false });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/discovery/offers?ids=${encodeURIComponent(key)}`)
      .then((res) => (res.ok ? res.json() : { offers: [], photos: {} }))
      .then((body: { offers: CatalogueOffer[]; photos: PhotoMap }) => {
        if (!cancelled) setState({ key, offers: new Map(body.offers.map((o) => [o.id, o])), photos: body.photos ?? {}, loaded: true });
      })
      .catch(() => {
        if (!cancelled) setState({ key, offers: new Map(), photos: {}, loaded: true });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const current = state.key === key;
  return { offers: current ? state.offers : new Map<string, CatalogueOffer>(), photos: current ? state.photos : {}, loaded: !key || (current && state.loaded) };
}
