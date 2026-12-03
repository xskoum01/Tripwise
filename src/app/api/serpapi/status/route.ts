import { isAdminAvailable } from "@/lib/admin/access";
import { NextResponse } from "next/server";
import { categoryLabel, CATEGORIES } from "@/lib/serpapi/budget";
import { getSerpApiClient } from "@/lib/serpapi/client";
import { DISCOVERY_PROFILES, enabledProfiles } from "@/lib/discovery/serpapiProfiles";

export const dynamic = "force-dynamic";

/** Credit usage and limits for the development-only administration page. Never returns the API key. */
export async function GET(request: Request) {
  if (!isAdminAvailable()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const client = getSerpApiClient();
  const configured = client.isConfigured();
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  let accountError: string | undefined;
  if (configured) {
    try {
      await client.refreshAccount(refresh); // free Account API, cached 10 min
    } catch (error) {
      accountError = error instanceof Error ? error.message : "Account API nedostupné";
    }
  }
  const summary = await client.budgetSummary();
  const settings = client.settings;
  return NextResponse.json({
    configured,
    enabled: configured && process.env.SERPAPI_ENABLED !== "false",
    accountError,
    summary,
    categories: CATEGORIES.map((c) => ({ id: c, label: categoryLabel(c), ...summary.byCategory[c] })),
    limits: {
      monthlyLimit: settings.monthlyLimit,
      reserveCredits: settings.reserveCredits,
      dailyLimit: settings.dailyLimit,
      hourlyLimit: settings.hourlyLimit,
      maxCreditsPerSearch: settings.maxCreditsPerSearch,
      maxCreditsPerScan: settings.maxCreditsPerScan,
      cacheTtlMinutes: settings.cacheTtlMinutes,
    },
    cacheEntries: await client.cacheEntries(),
    profiles: DISCOVERY_PROFILES.map((p) => ({ id: p.id, label: p.label, description: p.description, origins: p.origins, enabled: enabledProfiles().some((e) => e.id === p.id) })),
  });
}
