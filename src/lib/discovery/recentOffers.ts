"use client";

import type { DestinationPhoto } from "@/lib/destinations/photos";
import { publicTripId } from "@/lib/routes/publicId";
import type { CatalogueOffer } from "./types";

/**
 * Session cache of offers the user has seen in search results. Used as a
 * fallback for the trip detail page when the server catalogue could not store
 * the offer (e.g. read-only file system) — so a card click never dead-ends.
 */
const KEY = "tripwise_recent_offers";
const MAX = 80;

type Entry = { offer: CatalogueOffer; photo?: DestinationPhoto };

function read(): Entry[] {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as Entry[]) : [];
  } catch {
    return [];
  }
}

export function rememberOffers(entries: Entry[]): void {
  try {
    const ids = new Set(entries.map((e) => e.offer.id));
    const merged = [...entries, ...read().filter((e) => !ids.has(e.offer.id))].slice(0, MAX);
    window.sessionStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

/** Offers seen in this session whose public trip id matches (normally 0 or 1). */
export function recallOffersByPublicId(publicId: string): Entry[] {
  return read().filter((entry) => publicTripId(entry.offer.id) === publicId);
}
