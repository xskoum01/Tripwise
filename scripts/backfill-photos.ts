/**
 * Fills missing destination photos for the stored catalogue without a discovery scan.
 * Uses the destination photo service (local photos → cache → Wikimedia Commons); never
 * calls a flight provider, so it costs no SerpApi credit. Safe to repeat: resolved photos
 * and negative results are cached, existing entries are kept.
 *
 *   DISCOVERY_DATA_DIR=<data dir> npx vite-node -c vitest.config.ts scripts/backfill-photos.ts
 *   (optional PHOTO_BACKFILL_LIMIT: lookups per round, default 40, max 150; up to 4 rounds, 5 s
 *   between lookups and 60 s between rounds keep it under Wikimedia's rate limit)
 */
import { backfillPhotos, destinationCodesByFrequency, photoHintsFromOffers } from "@/lib/destinations/photoBackfill";
import { getCachedPhotos, pendingPhotoLookups, resolvePhotos } from "@/lib/destinations/photoService";
import { getCatalogueRepository } from "@/lib/discovery/repository";

const LOOKUP_DELAY_MS = 5000;
const ROUND_PAUSE_MS = 60_000;

async function main() {
  const limit = Math.max(0, Math.min(150, Number(process.env.PHOTO_BACKFILL_LIMIT ?? 40) || 0));
  const { offers } = await getCatalogueRepository().read();
  const hints = photoHintsFromOffers(offers);
  const report = await backfillPhotos(
    destinationCodesByFrequency(offers),
    { cached: getCachedPhotos, pending: pendingPhotoLookups, resolve: (codes, max) => resolvePhotos(codes, max, { delayMs: LOOKUP_DELAY_MS, hints }) },
    { limit, maxRounds: 4, pause: () => new Promise((resolve) => setTimeout(resolve, ROUND_PAUSE_MS)) },
  );
  console.log(JSON.stringify({ limit, ...report }, null, 1));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
