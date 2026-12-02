import { formatShortRange } from "@/lib/format/czech";
import type { DiscoveryConfig } from "./config";
import type { ScanProfile } from "./types";

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Builds the scan plan: every origin group × every date window. Night ranges
 * rotate across windows so short and longer trips both get discovered without
 * doubling the number of provider requests.
 */
export function buildScanProfiles(config: DiscoveryConfig, now: Date): ScanProfile[] {
  const start = addDays(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), config.startOffsetDays);
  const profiles: ScanProfile[] = [];

  for (let w = 0; w < config.windows; w += 1) {
    const from = addDays(start, w * config.windowDays);
    const to = addDays(from, config.windowDays - 1);
    const nights = config.nightRanges[w % config.nightRanges.length];

    for (const origins of config.originGroups) {
      const dateFrom = iso(from);
      const dateTo = iso(to);
      profiles.push({
        id: `${origins.join("+")}:${dateFrom}:${nights.min}-${nights.max}`,
        label: `${origins.join(" + ")} · ${formatShortRange(dateFrom, dateTo)} · ${nights.min}–${nights.max} nocí`,
        origins,
        dateFrom,
        dateTo,
        minNights: nights.min,
        maxNights: nights.max,
      });
    }
  }

  return profiles;
}
