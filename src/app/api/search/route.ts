import { NextResponse } from "next/server";
import { ingestSearchResponse } from "@/lib/discovery/ingest";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import { searchTrips } from "@/lib/search/searchService";
import { searchTelemetry } from "@/lib/telemetry/events";
import { getTelemetryRecorder, newEventId } from "@/lib/telemetry/recorder";
import type { SearchTripsInput } from "@/lib/search/types";

export async function POST(request: Request) {
  const isDevelopment = process.env.NODE_ENV !== "production";

  let body: (Omit<SearchTripsInput, "wish"> & { wish?: string; refresh?: boolean }) | undefined;
  try {
    body = (await request.json()) as Omit<SearchTripsInput, "wish"> & { wish?: string; refresh?: boolean };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (isDevelopment) {
    console.info(`[api/search] POST wish="${(body.wish ?? "").slice(0, 60)}" maxBudget=${body.maxBudget ?? "n/a"} origins=${JSON.stringify(body.origins ?? [])}`);
  }

  try {
    // Server-only fields are never taken from the browser.
    const { creditBudget: _budget, purpose: _purpose, skipCatalogue: _skip, overrides, ...rest } = body as typeof body & { refresh?: boolean; adults?: number };
    void _budget;
    void _purpose;
    void _skip;
    const safeOverrides = overrides ? Object.fromEntries(Object.entries(overrides).filter(([key]) => !["creditBudget", "purpose", "skipCatalogue"].includes(key))) : undefined;
    const refresh = (body as { refresh?: unknown }).refresh === true;
    const started = Date.now();
    const adultsRaw = Number((body as { adults?: unknown }).adults);
    const response = await searchTrips({
      ...rest,
      overrides: safeOverrides,
      wish: body.wish ?? "",
      purpose: "interactive",
      skipCatalogue: refresh,
      adults: Number.isFinite(adultsRaw) ? Math.min(9, Math.max(1, Math.round(adultsRaw))) : undefined,
    });

    // Diagnostics only (counts and categories, never the wish text); never blocks the response on failure.
    await getTelemetryRecorder().record(searchTelemetry(response, { id: newEventId(), at: new Date().toISOString(), durationMs: Date.now() - started, forcedRefresh: refresh }));

    // Real priced results become catalogue offers (dedup + price observations),
    // which gives every result a trip detail page. Best effort only.
    try {
      await ingestSearchResponse(getCatalogueRepository(), response);
    } catch (ingestError) {
      console.warn("[api/search] catalogue ingest failed:", ingestError instanceof Error ? ingestError.message : ingestError);
    }

    if (isDevelopment) {
      console.info(
        `[api/search] done exact=${response.exactResults.length} relaxed=${response.relaxedResults.length} warnings=${response.providerWarnings.length}`,
      );
    }

    return NextResponse.json(response);
  } catch (error) {
    const details = error instanceof Error ? error.message : "Unknown error";
    const stack = error instanceof Error ? error.stack : undefined;

    console.error("[api/search] searchTrips threw:", details, isDevelopment ? stack : "");

    return NextResponse.json(
      {
        error: "Search request failed",
        ...(isDevelopment ? { details, stack } : {}),
      },
      { status: 500 },
    );
  }
}
