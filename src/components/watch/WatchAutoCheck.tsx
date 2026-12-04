"use client";

import type { CatalogueOffer } from "@/lib/discovery/types";
import { useWatchCheck } from "@/lib/watch/store";

/**
 * Runs the watch matching engine against catalogue offers the page already
 * has (homepage). Renders nothing and fetches nothing.
 */
export function WatchAutoCheck({ offers }: { offers: CatalogueOffer[] }) {
  useWatchCheck(offers);
  return null;
}
