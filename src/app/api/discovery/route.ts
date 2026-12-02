import { NextResponse } from "next/server";
import { getCatalogueSnapshot } from "@/lib/discovery/queries";

export const dynamic = "force-dynamic";

/** Catalogue read endpoint. Reads the stored catalogue only — never searches providers. */
export async function GET() {
  const snapshot = await getCatalogueSnapshot();
  return NextResponse.json(snapshot);
}
