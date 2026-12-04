import { NextResponse } from "next/server";
import { getEurotripConfig } from "@/lib/eurotrip/config";
import { eurotripErrorResponse, readSmallJson } from "@/lib/eurotrip/httpResponses";
import { refreshLeg } from "@/lib/eurotrip/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Aktualizovat cenu" of one leg — Google Flights one-way for exactly that route and day (≤ 1 credit). */
export async function POST(request: Request) {
  if (!getEurotripConfig().enabled) return NextResponse.json({ error: "Eurotrip je vypnutý." }, { status: 404 });
  const body = await readSmallJson(request, 512);
  const id = body?.itineraryId;
  const legIndex = Number(body?.legIndex);
  if (typeof id !== "string" || !/^[0-9a-f]{8}$/.test(id) || !Number.isInteger(legIndex) || legIndex < 0 || legIndex > 3) {
    return NextResponse.json({ error: "Neplatný požadavek." }, { status: 400 });
  }
  try {
    return NextResponse.json(await refreshLeg(id, legIndex), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return eurotripErrorResponse(error);
  }
}
