import { NextResponse } from "next/server";
import { resolvePhotos } from "@/lib/destinations/photoService";

export const dynamic = "force-dynamic";

const MAX_LOOKUPS_PER_REQUEST = 6;

/**
 * Photos for destination airport codes. Uses local photos and the cache, and
 * resolves at most a few missing photos per request (results are cached).
 */
export async function GET(request: Request) {
  const codes = (new URL(request.url).searchParams.get("codes") ?? "")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter((code) => /^[A-Z]{3}$/.test(code))
    .slice(0, 40);
  if (codes.length === 0) return NextResponse.json({ photos: {} });
  return NextResponse.json({ photos: await resolvePhotos(codes, MAX_LOOKUPS_PER_REQUEST) });
}
