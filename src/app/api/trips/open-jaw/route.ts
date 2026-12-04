import { NextResponse } from "next/server";
import { isOpenJawEnabled } from "@/lib/openJaw/config";
import { lookupOpenJaw } from "@/lib/openJaw/service";
import { serpApiErrorResponse } from "@/lib/serpapi/httpErrors";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * "Porovnat návrat na jiné letiště" — explicit action, ≤ 2 paid searches
 * (Google Flights one-way there, and back to several airports in one request).
 * Responds with normalised one-way flights only — no keys, no SerpApi URLs.
 */
export async function POST(request: Request) {
  if (!isOpenJawEnabled()) return NextResponse.json({ error: "Porovnání návratu na jiné letiště je vypnuté." }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { offerId?: unknown; returnAirports?: unknown };
  if (typeof body.offerId !== "string" || body.offerId.length > 200) return NextResponse.json({ error: "Chybí id nabídky." }, { status: 400 });
  const airports = Array.isArray(body.returnAirports) ? body.returnAirports.filter((c): c is string => typeof c === "string" && c.length <= 3).slice(0, 6) : undefined;
  try {
    return NextResponse.json(await lookupOpenJaw(body.offerId, airports), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serpApiErrorResponse(error);
  }
}
