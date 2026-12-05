import { NextResponse } from "next/server";
import { photoHintsFromOffers } from "@/lib/destinations/photoBackfill";
import { resolvePhotos } from "@/lib/destinations/photoService";
import { getDiscoveryConfig } from "@/lib/discovery/config";
import { getScanAvailability } from "@/lib/discovery/queries";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import { runDiscoveryScan, ScanInProgressError, ScanTooSoonError } from "@/lib/discovery/scanner";
import { enabledProfiles } from "@/lib/discovery/serpapiProfiles";
import { CreditBudget } from "@/lib/serpapi/budget";
import { getSerpApiClient } from "@/lib/serpapi/client";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { searchTrips } from "@/lib/search/searchService";
import { discoveryCounts } from "@/lib/telemetry/discovery";
import { discoveryTelemetry } from "@/lib/telemetry/events";
import { getTelemetryRecorder, newEventId } from "@/lib/telemetry/recorder";

export const dynamic = "force-dynamic";
// A full scan runs several searches sequentially with pauses between them.
export const maxDuration = 300;

/**
 * Manual catalogue refresh (MVP). Runs the configured discovery scan with the
 * existing search engine. Guarded by a cooldown, a scan lock and — in
 * production builds — an explicit opt-in flag.
 *
 * Body (optional): { "profiles": ["weekend", "beach"] } refreshes only the
 * given SerpApi discovery profiles (saves credits).
 *
 * Scheduled refresh is prepared but disabled: it requires
 * DISCOVERY_SCHEDULE_ENABLED=true and the header x-tripwise-schedule-token
 * matching DISCOVERY_SCHEDULE_TOKEN. Scheduled runs never borrow credits
 * from other allocations.
 */
export async function POST(request: Request) {
  const scheduleHeader = request.headers.get("x-tripwise-schedule-token");
  const scheduled = scheduleHeader !== null;
  if (scheduled) {
    const token = process.env.DISCOVERY_SCHEDULE_TOKEN;
    if (process.env.DISCOVERY_SCHEDULE_ENABLED !== "true" || !token || scheduleHeader !== token) {
      return NextResponse.json({ error: "Plánované objevování je vypnuté." }, { status: 403 });
    }
  }
  const body = (await request.json().catch(() => ({}))) as { profiles?: unknown };
  const requested = Array.isArray(body.profiles) ? body.profiles.filter((p): p is string => typeof p === "string") : [];
  const availability = getScanAvailability();
  if (!availability.allowed) {
    return NextResponse.json({ error: availability.reason }, { status: 403 });
  }

  const config = getDiscoveryConfig();
  const serpapiConfig = getSerpApiConfig();
  const useSerpApi = getSerpApiClient().isConfigured() && process.env.SERPAPI_ENABLED !== "false";
  const profiles = enabledProfiles().filter((p) => requested.length === 0 || requested.includes(p.id));
  if (useSerpApi && profiles.length === 0) return NextResponse.json({ error: "Neznámý profil objevování." }, { status: 400 });
  try {
    const repository = getCatalogueRepository();
    const before = await repository.read();
    const started = new Date();
    const summary = await runDiscoveryScan({
      repository,
      search: (input) => searchTrips(scheduled ? { ...input, overrides: { ...input.overrides, automated: true } } : input),
      config,
      // A full scan rotates a bounded number of long-haul steps; an explicit profile refresh runs what was asked.
      serpapi: useSerpApi
        ? {
            profiles,
            creditBudget: new CreditBudget(serpapiConfig.maxCreditsPerScan),
            maxLongHaulSteps: requested.length > 0 ? undefined : config.longHaulStepsPerScan,
            deferUnproductive: requested.length === 0,
          }
        : undefined,
      onDestinations: async (codes) => {
        // Offer names let photos resolve for airports the destination registry does not know.
        const hints = photoHintsFromOffers((await repository.read()).offers);
        await resolvePhotos(codes, config.photoLookupsPerScan, { hints });
      },
    });
    const after = await repository.read();
    await getTelemetryRecorder().record(
      discoveryTelemetry(summary, discoveryCounts(before, after, started.toISOString(), new Date()), { id: newEventId(), at: new Date().toISOString(), durationMs: Date.now() - started.getTime() }),
    );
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
