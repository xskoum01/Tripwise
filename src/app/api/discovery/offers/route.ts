import { NextResponse } from "next/server";
import { getOffersByIds } from "@/lib/discovery/queries";

export const dynamic = "force-dynamic";

/** Current catalogue state (incl. expired, not yet pruned) for the given offer ids. */
export async function GET(request: Request) {
  const ids = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 100);
  if (ids.length === 0) return NextResponse.json({ offers: [], photos: {} });
  return NextResponse.json(await getOffersByIds(ids));
}
