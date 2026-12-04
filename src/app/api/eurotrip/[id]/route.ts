import { NextResponse } from "next/server";
import { getEurotripConfig } from "@/lib/eurotrip/config";
import { getStoredEurotrip } from "@/lib/eurotrip/service";
import { isStoredExpired } from "@/lib/eurotrip/store";

export const dynamic = "force-dynamic";

/** A stored Eurotrip (read-only, no provider calls). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!getEurotripConfig().enabled) return NextResponse.json({ error: "Eurotrip je vypnutý." }, { status: 404 });
  const { id } = await params;
  const stored = await getStoredEurotrip(id);
  if (!stored) return NextResponse.json({ error: "Eurotrip nenalezen." }, { status: 404 });
  return NextResponse.json({ itinerary: stored.itinerary, lastCheckedAt: stored.lastCheckedAt, expiresAt: stored.expiresAt, expired: isStoredExpired(stored, new Date()) }, { headers: { "Cache-Control": "no-store" } });
}
