import { regionOfDestination, type WorldRegion } from "@/lib/destinations/regions";

/**
 * Explore scopes of a flexible search (pure, client-safe): Europe (default),
 * anywhere, or a world region ("Asie", "Karibik", "exotika"). How a scope is
 * expressed towards Google Travel Explore (which area id) lives in
 * `lib/serpapi/exploreAreas.ts`; here only what the scope *means*: which
 * destination regions match it and which trip-length intent it implies.
 */

export type RegionScope = "asia" | "southeast-asia" | "indian-ocean" | "middle-east" | "north-america" | "caribbean" | "africa" | "oceania" | "exotic";

export type ExploreScope = "europe" | "world" | RegionScope;

export type RegionScopeDefinition = {
  label: string;
  /** Destinations matching the scope (results outside are not matches). */
  regions: WorldRegion[];
  /** Long-haul scopes use the long-haul duration policy (unless the user gave a length). */
  longHaul: boolean;
};

const LONG_HAUL_ALL: WorldRegion[] = ["asia", "indian-ocean", "africa", "north-america", "caribbean", "latin-america", "oceania"];

export const REGION_SCOPES: Record<RegionScope, RegionScopeDefinition> = {
  asia: { label: "Asie", regions: ["asia", "indian-ocean", "middle-east"], longHaul: true },
  "southeast-asia": { label: "Jihovýchodní Asie", regions: ["asia"], longHaul: true },
  "indian-ocean": { label: "Indický oceán", regions: ["indian-ocean"], longHaul: true },
  "middle-east": { label: "Blízký východ", regions: ["middle-east"], longHaul: false },
  "north-america": { label: "Severní Amerika", regions: ["north-america", "caribbean"], longHaul: true },
  caribbean: { label: "Karibik", regions: ["caribbean"], longHaul: true },
  africa: { label: "Afrika", regions: ["africa", "indian-ocean", "north-africa"], longHaul: true },
  oceania: { label: "Austrálie a Oceánie", regions: ["oceania"], longHaul: true },
  exotic: { label: "Exotika", regions: LONG_HAUL_ALL, longHaul: true },
};

export function isRegionScope(scope: string | undefined): scope is RegionScope {
  return scope !== undefined && scope in REGION_SCOPES;
}

/** True when a destination lies in the region scope; non-region scopes match everything. */
export function matchesExploreScope(scope: ExploreScope | undefined, destination: { code: string; country?: string }): boolean {
  if (!isRegionScope(scope)) return true;
  const region = regionOfDestination(destination.code, destination.country);
  return region !== undefined && REGION_SCOPES[scope].regions.includes(region);
}

export function isLongHaulScope(scope: ExploreScope | undefined): boolean {
  return isRegionScope(scope) && REGION_SCOPES[scope].longHaul;
}
