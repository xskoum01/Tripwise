import type { ExploreScope, RegionScope } from "@/lib/search/regionScopes";
import { EUROPE_KGMID } from "./searchParams";

/**
 * Google Travel Explore `arrival_area_id` per region scope.
 *
 * SerpApi documents only Europe (/m/02j9z) and country examples; the other
 * values are Google Knowledge Graph ids. Live-verified on 2026-12-04:
 *   - Asia /m/0j0k → 99 destinations (31 priced) incl. Gulf, India, SE Asia, Japan, Maldives (unpriced)
 *   - North America /m/059g4 → incl. Mexico and the Caribbean (52 priced)
 * Explore *without* an area returned Europe/Turkey only, so "anywhere" never
 * surfaces long-haul trips. Scopes without a verified id of their own use a
 * verified parent area and are narrowed by destination region afterwards
 * (see `regionScopes.ts`). Unverified ids are used only for Africa and
 * Oceania (no verified parent) and can be switched per scope with
 * EXPLORE_REGION_AREAS="caribbean=/m/0261m,middle-east=/m/04wsz".
 */

export const ASIA_KGMID = "/m/0j0k";
export const NORTH_AMERICA_KGMID = "/m/059g4";

/** Knowledge-graph ids that exist but were NOT verified with Explore (documentation / env opt-in). */
export const UNVERIFIED_KGMIDS = {
  africa: "/m/0dg3n1",
  "middle-east": "/m/04wsz",
  "southeast-asia": "/m/073q1",
  caribbean: "/m/0261m",
  oceania: "/m/05nrg",
} as const;

export type ExploreArea = { kgmid: string; verified: boolean };

const DEFAULT_AREAS: Record<RegionScope, ExploreArea> = {
  asia: { kgmid: ASIA_KGMID, verified: true },
  "southeast-asia": { kgmid: ASIA_KGMID, verified: true },
  "indian-ocean": { kgmid: ASIA_KGMID, verified: true },
  "middle-east": { kgmid: ASIA_KGMID, verified: true },
  exotic: { kgmid: ASIA_KGMID, verified: true },
  "north-america": { kgmid: NORTH_AMERICA_KGMID, verified: true },
  caribbean: { kgmid: NORTH_AMERICA_KGMID, verified: true },
  africa: { kgmid: UNVERIFIED_KGMIDS.africa, verified: false },
  oceania: { kgmid: UNVERIFIED_KGMIDS.oceania, verified: false },
};

const KGMID = /^\/[mg]\/[0-9a-z_]+$/;

/** Region areas with optional env overrides (invalid entries are ignored). */
export function exploreRegionAreas(env: Record<string, string | undefined> = process.env): Record<RegionScope, ExploreArea> {
  const areas = { ...DEFAULT_AREAS };
  for (const entry of (env.EXPLORE_REGION_AREAS ?? "").split(",")) {
    const [scope, kgmid] = entry.split("=").map((part) => part?.trim());
    if (scope && kgmid && scope in areas && KGMID.test(kgmid)) areas[scope as RegionScope] = { kgmid, verified: false };
  }
  return areas;
}

/** `arrival_area_id` for a scope: Europe by default, none for "world". */
export function exploreAreaFor(scope: ExploreScope | undefined, env?: Record<string, string | undefined>): string | undefined {
  if (scope === undefined || scope === "europe") return EUROPE_KGMID;
  if (scope === "world") return undefined;
  return exploreRegionAreas(env)[scope].kgmid;
}
