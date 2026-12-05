import type { PhotoMap } from "./photos";

/**
 * Photo backfill for destinations already in the catalogue (pure orchestration).
 *
 * A discovery scan resolves only a few photos per run, so a scan that adds many
 * new destinations (e.g. a long-haul region) leaves most of them on the
 * placeholder. The backfill resolves the missing ones from the destination
 * photo service on its own — no flight search, no SerpApi credit. Cached
 * results (negative ones included) are respected by the resolver.
 */

export type PhotoResolver = {
  /** Photos known without any network lookup (local assets, cache). */
  cached(codes: string[]): Promise<PhotoMap>;
  /** Looks up at most `limit` missing photos, then returns the full map. */
  resolve(codes: string[], limit: number): Promise<PhotoMap>;
  /** Codes that still need a lookup (no photo and no fresh negative result). */
  pending(codes: string[]): Promise<string[]>;
};

export type BackfillOptions = {
  /** Lookups per round. */
  limit: number;
  /** A round that leaves lookups pending (e.g. stopped by a rate limit) is followed by another, up to this many. */
  maxRounds?: number;
  /** Waits between rounds. */
  pause?: () => Promise<void>;
};

export type PhotoBackfillReport = {
  destinations: number;
  withPhotoBefore: number;
  withPhotoAfter: number;
  /** Destination codes still on the placeholder (no suitable photo or not looked up yet). */
  stillMissing: string[];
  /** Of those, the ones not looked up yet (a later run continues with them). */
  notLookedUp: string[];
  rounds: number;
};

/** City and country per destination code from catalogue offers — names airports the destination registry does not know. */
export function photoHintsFromOffers(offers: Array<{ destinationCode: string; city?: string; country?: string }>): Record<string, { city?: string; country?: string }> {
  return Object.fromEntries(offers.map((offer) => [offer.destinationCode, { city: offer.city, country: offer.country }]));
}

/** Unique destination codes, the most frequent first (the destinations users see most). */
export function destinationCodesByFrequency(offers: Array<{ destinationCode: string }>): string[] {
  const counts = new Map<string, number>();
  for (const { destinationCode } of offers) counts.set(destinationCode, (counts.get(destinationCode) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([code]) => code);
}

export async function backfillPhotos(codes: string[], resolver: PhotoResolver, { limit, maxRounds = 1, pause = async () => {} }: BackfillOptions): Promise<PhotoBackfillReport> {
  const unique = [...new Set(codes)];
  const before = await resolver.cached(unique);
  // Destinations without a photo go first, so the lookup budget is spent on them.
  const ordered = [...unique.filter((code) => !before[code]), ...unique.filter((code) => before[code])];
  let pending = await resolver.pending(ordered);
  let rounds = 0;
  while (pending.length > 0 && rounds < maxRounds && limit > 0) {
    if (rounds > 0) await pause();
    await resolver.resolve(ordered, limit);
    rounds += 1;
    const left = await resolver.pending(ordered);
    if (left.length === pending.length) break; // no progress — try again in a later run
    pending = left;
  }
  const after = await resolver.cached(unique);
  return {
    destinations: unique.length,
    withPhotoBefore: unique.filter((code) => before[code]).length,
    withPhotoAfter: unique.filter((code) => after[code]).length,
    stillMissing: unique.filter((code) => !after[code]),
    notLookedUp: pending,
    rounds,
  };
}
