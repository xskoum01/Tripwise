import type { WatchCheckReport } from "@/lib/watch/telemetry";

/**
 * Browser side of watch telemetry: posts the numbers of one check to Tripwise's
 * own /api/telemetry (never a provider; no rule contents, no offers).
 */
/** Fire-and-forget: telemetry never affects the watch check. */
export function reportWatchCheck(report: WatchCheckReport): void {
  if (report.rules === 0 || typeof fetch === "undefined") return;
  void fetch("/api/telemetry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ watch: report }), keepalive: true }).catch(() => undefined);
}
