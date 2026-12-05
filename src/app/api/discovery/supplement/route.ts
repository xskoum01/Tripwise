import { NextResponse } from "next/server";
import { isAdminAvailable } from "@/lib/admin/access";
import { ScanInProgressError, ScanTooSoonError } from "@/lib/discovery/scanner";
import { runTravelpayoutsSupplement, travelpayoutsSupplementStatus } from "@/lib/discovery/supplements/travelpayoutsService";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Travelpayouts discovery supplement (operator tool, manual only).
 * GET: availability + last run. POST: one bounded run (21 free Data API
 * requests, no SerpApi credits), guarded by flags, cooldown and the scan lock.
 * Never scheduled; never available outside the admin gate.
 */
export async function GET() {
  if (!isAdminAvailable()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await travelpayoutsSupplementStatus());
}

export async function POST() {
  if (!isAdminAvailable()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const status = await travelpayoutsSupplementStatus();
  if (!status.available) return NextResponse.json({ error: status.reason }, { status: 403 });
  try {
    const summary = await runTravelpayoutsSupplement();
    return NextResponse.json({ summary });
  } catch (error) {
    if (error instanceof ScanInProgressError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof ScanTooSoonError) return NextResponse.json({ error: error.message, retryAfterSeconds: Math.ceil(error.retryAfterSeconds) }, { status: 429 });
    console.error("[api/discovery/supplement] run failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Doplnění z Travelpayouts se nepodařilo." }, { status: 500 });
  }
}
