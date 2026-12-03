import { isAdminAvailable } from "@/lib/admin/access";
import { NextResponse } from "next/server";
import { getProviderStatuses } from "@/lib/providers/status";

export async function GET() {
  if (!isAdminAvailable()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ providers: getProviderStatuses() });
}
