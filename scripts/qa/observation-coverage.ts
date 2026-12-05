/**
 * QA ONLY, read-only, never calls SerpApi: how much price evidence the catalogue carries today, measured with
 * the app's own reference rules (`assessReference`), and which routes would gain route-period evidence from
 * one Calendar request each. Feeds the observation-strategy section of docs/qa/phase4-2026-12-04.
 *
 *   DISCOVERY_DATA_DIR=<copy of .data> npx vite-node -c vitest.config.ts scripts/qa/observation-coverage.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { assessReference, MIN_ROUTE_TRIPS, referencePoints, stayBucket } from "@/lib/intelligence/priceEvidence";

async function main() {
  const dir = process.env.DISCOVERY_DATA_DIR;
  if (!dir) throw new Error("Set DISCOVERY_DATA_DIR (a copy of .data).");
  const catalogue = JSON.parse(await readFile(path.join(dir, "discovery-catalogue.json"), "utf8")) as { offers: CatalogueOffer[] };
  const now = new Date(process.env.COVERAGE_NOW ?? Date.now());
  const offers = catalogue.offers;
  const points = referencePoints(offers, now);

  const levels = new Map<string, number>();
  for (const offer of offers) {
    const level = assessReference(offer, points).level;
    levels.set(level, (levels.get(level) ?? 0) + 1);
  }

  // Route × stay bucket: distinct trips today, and how many offers sit on it (demand proxy).
  const groups = new Map<string, { trips: number; offers: number; origins: Set<string> }>();
  for (const p of points) {
    const key = `${p.origin}-${p.destinationCode} ${stayBucket(p.nights)}`;
    const g = groups.get(key) ?? { trips: 0, offers: 0, origins: new Set() };
    g.trips += 1;
    groups.set(key, g);
  }
  for (const o of offers) {
    const g = groups.get(`${o.origin}-${o.destinationCode} ${stayBucket(o.nights)}`);
    if (g) g.offers += 1;
  }
  const short = [...groups.entries()].filter(([, g]) => g.trips < MIN_ROUTE_TRIPS).sort((a, b) => b[1].offers - a[1].offers);
  const bySource = new Map<string, number>();
  for (const o of offers) bySource.set(o.source.provider, (bySource.get(o.source.provider) ?? 0) + 1);
  const histories = offers.map((o) => o.priceHistory?.length ?? 0);

  console.log(JSON.stringify({
    now: now.toISOString(),
    offers: offers.length,
    referencePoints: points.length,
    bySource: Object.fromEntries(bySource),
    evidenceLevels: Object.fromEntries(levels),
    offersWithEvidence: offers.length - (levels.get("none") ?? 0),
    itineraryHistory: { withAtLeast3: histories.filter((h) => h >= 3).length, single: histories.filter((h) => h <= 1).length },
    routeStayGroups: groups.size,
    groupsBelowMinTrips: short.length,
    oneCalendarCreditEach: short.slice(0, 15).map(([key, g]) => `${key} (${g.trips} trips, ${g.offers} offers)`),
  }, null, 1));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
