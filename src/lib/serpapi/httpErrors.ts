import { NextResponse } from "next/server";
import { SerpApiError } from "./errors";

/** Converts SerpApi errors into safe JSON responses (no credentials, no API URLs). */
export function serpApiErrorResponse(error: unknown) {
  if (error instanceof SerpApiError) {
    const status = { not_configured: 503, auth: 502, quota_exhausted: 429, rate_limited: 429, budget_blocked: 429, timeout: 504, bad_request: 400, server: 502, network: 502 }[error.code];
    return NextResponse.json({ error: error.userMessage, detail: error.detail, code: error.code }, { status });
  }
  console.error("[serpapi] unexpected error:", error instanceof Error ? error.name : "unknown");
  return NextResponse.json({ error: "Nepodařilo se načíst data o letu.", code: "unknown" }, { status: 500 });
}
