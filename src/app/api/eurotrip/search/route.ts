import { NextResponse } from "next/server";
import { isAdminAvailable } from "@/lib/admin/access";
import { getCachedPhotos } from "@/lib/destinations/photoService";
import { eurotripMaxDestinations, getEurotripConfig } from "@/lib/eurotrip/config";
import { eurotripErrorResponse, readSmallJson } from "@/lib/eurotrip/httpResponses";
import { parseEurotripRequest } from "@/lib/eurotrip/request";
import { searchEurotrip } from "@/lib/eurotrip/service";
import { eurotripTelemetry } from "@/lib/telemetry/events";
import { getTelemetryRecorder, newEventId } from "@/lib/telemetry/recorder";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * "Najdi mi Eurotrip" — an explicit user action. Validated and
 * clamped input; at most EUROTRIP_MAX_CREDITS_PER_SEARCH paid searches (hard max 10).
 * The response carries itineraries only — never keys or SerpApi URLs; the
 * credit diagnostics are returned only in development (admin).
 */
export async function POST(request: Request) {
  if (!getEurotripConfig().enabled) return NextResponse.json({ error: "Eurotrip je vypnutý." }, { status: 404 });
  const body = await readSmallJson(request, 4096);
  if (!body) return NextResponse.json({ error: "Neplatný požadavek." }, { status: 400 });
  const parsed = parseEurotripRequest(body, new Date(), { maxDestinations: eurotripMaxDestinations() });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const started = Date.now();
    const result = await searchEurotrip(parsed.request);
    await getTelemetryRecorder().record(eurotripTelemetry(parsed.request, result, { id: newEventId(), at: new Date().toISOString(), durationMs: Date.now() - started }));
    // Photos from local assets and the photo cache only — no lookups on a search.
    const photos = await getCachedPhotos(result.cards.flatMap((card) => card.itinerary.stays.map((stay) => stay.code))).catch(() => ({}));
    const payload = { ...result, photos, diagnostics: isAdminAvailable() ? result.diagnostics : undefined };
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return eurotripErrorResponse(error);
  }
}
