import { NextResponse } from "next/server";
import { summarizeTelemetry } from "@/lib/telemetry/aggregate";
import { parseWatchReport, watchTelemetry } from "@/lib/telemetry/events";
import { getTelemetryRecorder, newEventId } from "@/lib/telemetry/recorder";

export const dynamic = "force-dynamic";

/**
 * GET — aggregated search telemetry (rates, averages, monthly totals). No raw
 * events: they carry no personal text either, but the summary is all the UI
 * and the cost model need.
 * POST — a watch check report from the browser (numbers only, validated).
 */
export async function GET() {
  const doc = await getTelemetryRecorder().read();
  return NextResponse.json({ summary: summarizeTelemetry(doc.events), totals: doc.totals }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (text.length > 512) return NextResponse.json({ error: "Příliš velký požadavek." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Neplatný požadavek." }, { status: 400 });
  }
  const report = parseWatchReport((body as { watch?: unknown })?.watch);
  if (!report) return NextResponse.json({ error: "Neplatný požadavek." }, { status: 400 });
  await getTelemetryRecorder().record(watchTelemetry(report, { id: newEventId(), at: new Date().toISOString() }));
  return new NextResponse(null, { status: 204 });
}
