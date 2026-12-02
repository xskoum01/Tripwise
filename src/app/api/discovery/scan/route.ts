import { NextResponse } from "next/server";
import { resolvePhotos } from "@/lib/destinations/photoService";
import { getDiscoveryConfig } from "@/lib/discovery/config";
import { getScanAvailability } from "@/lib/discovery/queries";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import { runDiscoveryScan, ScanInProgressError, ScanTooSoonError } from "@/lib/discovery/scanner";
import { searchTrips } from "@/lib/search/searchService";

export const dynamic = "force-dynamic";
// A full scan runs several searches sequentially with pauses between them.
export const maxDuration = 300;

/**
 * Manual catalogue refresh (MVP). Runs the configured discovery scan with the
 * existing search engine. Guarded by a cooldown, a scan lock and — in
 * production builds — an explicit opt-in flag.
 */
export async function POST() {
  const availability = getScanAvailability();
  if (!availability.allowed) {
    return NextResponse.json({ error: availability.reason }, { status: 403 });
  }

  const config = getDiscoveryConfig();
  try {
    const summary = await runDiscoveryScan({
      repository: getCatalogueRepository(),
      search: searchTrips,
      config,
      onDestinations: async (codes) => {
        await resolvePhotos(codes, config.photoLookupsPerScan);
      },
    });
    return NextResponse.json({ summary });
  } catch (error) {
    if (error instanceof ScanInProgressError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof ScanTooSoonError) {
      return NextResponse.json({ error: error.message, retryAfterSeconds: Math.ceil(error.retryAfterSeconds) }, { status: 429 });
    }
    console.error("[api/discovery/scan] scan failed:", error);
    return NextResponse.json({ error: "Objevování se nepodařilo dokončit." }, { status: 500 });
  }
}
