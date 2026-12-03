import { NextResponse } from "next/server";
import { serpApiErrorResponse } from "@/lib/serpapi/httpErrors";
import { bookingOptionsFor } from "@/lib/serpapi/offerRefresh";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Booking options (airline / agencies) for a refreshed trip — Google redirect forms, no prices guaranteed. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { offerId?: unknown };
  if (typeof body.offerId !== "string" || body.offerId.length > 200) return NextResponse.json({ error: "Chybí id nabídky." }, { status: 400 });
  try {
    return NextResponse.json(await bookingOptionsFor(body.offerId));
  } catch (error) {
    return serpApiErrorResponse(error);
  }
}
