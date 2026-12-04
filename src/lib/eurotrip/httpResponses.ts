import { NextResponse } from "next/server";
import { serpApiErrorResponse } from "@/lib/serpapi/httpErrors";
import { EurotripUnavailableError } from "./service";

/** Errors of Eurotrip actions → safe JSON (Czech message, no credentials, no provider URLs). */
export function eurotripErrorResponse(error: unknown) {
  if (error instanceof EurotripUnavailableError) return NextResponse.json({ error: error.message, code: "unavailable" }, { status: 503 });
  return serpApiErrorResponse(error);
}

/** Reads a small JSON body; undefined when it is too large or not JSON. */
export async function readSmallJson(request: Request, maxBytes: number): Promise<Record<string, unknown> | undefined> {
  const text = await request.text().catch(() => "");
  if (text.length === 0 || text.length > maxBytes) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
