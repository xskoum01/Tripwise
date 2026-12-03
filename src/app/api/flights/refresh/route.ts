import { NextResponse } from "next/server";
import { serpApiErrorResponse } from "@/lib/serpapi/httpErrors";
import { refreshOfferPrice } from "@/lib/serpapi/offerRefresh";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** "Aktualizovat cenu" — one Google Flights query for exactly this route and dates (≤ 2 credits). */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { offerId?: unknown };
  if (typeof body.offerId !== "string" || body.offerId.length > 200) return NextResponse.json({ error: "Chybí id nabídky." }, { status: 400 });
  try {
    return NextResponse.json(await refreshOfferPrice(body.offerId));
  } catch (error) {
    return serpApiErrorResponse(error);
  }
}
