import { SOFT_FLIGHT_BUDGET_CZK } from "@/lib/destinations/regions";
import type { ExploreScope } from "@/lib/search/regionScopes";
import type { DestinationMode, OriginAirport, SearchTripsInput } from "@/lib/search/types";

/**
 * Discovery profiles for the SerpApi-backed catalogue scan. Each profile ×
 * departure airport is one Google Travel Explore search (1 credit unless
 * cached). Profiles can be enabled/disabled with DISCOVERY_SERPAPI_PROFILES
 * (comma-separated ids) and refreshed individually from the administration page.
 *
 * Long-haul profiles (`longHaul: true`) are appended: a scan runs every other
 * profile first and at most DISCOVERY_LONG_HAUL_STEPS_PER_SCAN long-haul steps,
 * chosen by rotation (see profileRotation.ts), all within the scan's credit cap.
 */

export type DiscoveryProfileId =
  | "cheap-europe"
  | "weekend"
  | "beach"
  | "warm"
  | "regional"
  | "last-minute"
  | "summer"
  | "asia"
  | "middle-east"
  | "north-america"
  | "caribbean"
  | "long-haul";

export type DiscoveryProfile = {
  id: DiscoveryProfileId;
  label: string;
  description: string;
  origins: OriginAirport[];
  destinationMode: DestinationMode;
  nights: [number, number];
  scope: ExploreScope;
  beaches?: boolean;
  minTemperatureC?: number;
  /** Fixed month (1–12); Explore only covers the next 6 months. */
  month?: number;
  /** Departure within this many days from today. */
  withinDays?: number;
  /** Long-haul profile: bounded and rotated so it never starves the European ones. */
  longHaul?: boolean;
  /** Illustrative flight budget (CZK) — soft policy for ranking/highlighting, never a filter. */
  softBudgetCzk?: number;
  /** false = only runs when listed in DISCOVERY_SERPAPI_PROFILES. */
  enabledByDefault?: boolean;
};

export const DISCOVERY_PROFILES: DiscoveryProfile[] = [
  { id: "cheap-europe", label: "Nejlevnější Evropa", description: "Nejlevnější týdenní výlety po Evropě", origins: ["PRG", "VIE"], destinationMode: "any", nights: [5, 10], scope: "europe" },
  { id: "weekend", label: "Víkendy", description: "Prodloužené víkendy (2–4 noci)", origins: ["PRG", "VIE"], destinationMode: "any", nights: [1, 4], scope: "europe" },
  { id: "beach", label: "K moři", description: "Plážové destinace", origins: ["PRG", "VIE"], destinationMode: "sea", nights: [5, 10], scope: "world", beaches: true },
  { id: "warm", label: "Za teplem", description: "Destinace s průměrem 20 °C a víc", origins: ["PRG"], destinationMode: "warm", nights: [5, 10], scope: "world", minTemperatureC: 20 },
  { id: "regional", label: "Regionální letiště", description: "Lety z Brna, Pardubic, Katovic a Bratislavy", origins: ["BRQ", "PED", "KTW", "BTS"], destinationMode: "any", nights: [5, 10], scope: "world" },
  { id: "last-minute", label: "Last minute", description: "Odlety v nejbližších 3 týdnech", origins: ["PRG", "VIE"], destinationMode: "any", nights: [1, 10], scope: "europe", withinDays: 21 },
  { id: "summer", label: "Letní dovolená", description: "Červenec u moře", origins: ["PRG", "VIE"], destinationMode: "sea", nights: [5, 10], scope: "world", beaches: true, month: 7 },
  // ── Long-haul (Explore region areas, see lib/serpapi/exploreAreas.ts) ──
  // Indian Ocean has no area of its own: the Asia area contains the Maldives / Sri Lanka, so it is folded in here.
  { id: "asia", label: "Asie a Indický oceán", description: "Thajsko, Bali, Vietnam, Japonsko, Maledivy … na 10–21 nocí", origins: ["PRG", "VIE"], destinationMode: "any", nights: [10, 21], scope: "asia", longHaul: true, softBudgetCzk: SOFT_FLIGHT_BUDGET_CZK.asia },
  { id: "middle-east", label: "Blízký východ", description: "Dubaj, Abú Dhabí, Omán na 4–8 nocí", origins: ["PRG", "VIE"], destinationMode: "any", nights: [4, 8], scope: "middle-east", longHaul: true, softBudgetCzk: SOFT_FLIGHT_BUDGET_CZK["middle-east"] },
  { id: "north-america", label: "Severní Amerika", description: "New York, Kalifornie, Kanada na 7–14 nocí", origins: ["PRG", "VIE"], destinationMode: "any", nights: [7, 14], scope: "north-america", longHaul: true, softBudgetCzk: SOFT_FLIGHT_BUDGET_CZK["north-america"] },
  { id: "caribbean", label: "Karibik", description: "Cancún, Punta Cana, Kuba na 10–16 nocí", origins: ["PRG", "VIE"], destinationMode: "any", nights: [10, 16], scope: "caribbean", longHaul: true, softBudgetCzk: SOFT_FLIGHT_BUDGET_CZK.caribbean },
  // Explore without an area returned only Europe/Turkey (probe 2026-12-04) — kept configurable, off by default.
  { id: "long-haul", label: "Dálky kamkoli", description: "Explore bez oblasti (zatím vrací hlavně Evropu)", origins: ["PRG", "VIE"], destinationMode: "any", nights: [10, 21], scope: "world", longHaul: true, enabledByDefault: false },
];

export function enabledProfiles(env: NodeJS.ProcessEnv = process.env): DiscoveryProfile[] {
  const list = env.DISCOVERY_SERPAPI_PROFILES?.split(",").map((s) => s.trim()).filter(Boolean);
  return list && list.length > 0 ? DISCOVERY_PROFILES.filter((p) => list.includes(p.id)) : DISCOVERY_PROFILES.filter((p) => p.enabledByDefault !== false);
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type DiscoveryStep = { id: string; profileId: DiscoveryProfileId; label: string; input: SearchTripsInput; longHaul: boolean };

/** Expands profiles into one search per departure airport. */
export function buildDiscoverySteps(profiles: DiscoveryProfile[], now: Date): DiscoveryStep[] {
  return profiles.flatMap((profile) =>
    profile.origins.map((origin) => {
      const window = profile.withinDays
        ? { dateFrom: iso(new Date(now.getTime() + 2 * 86400000)), dateTo: iso(new Date(now.getTime() + profile.withinDays * 86400000)) }
        : {};
      return {
        id: `${profile.id}:${origin}`,
        profileId: profile.id,
        label: `${profile.label} · ${origin}`,
        longHaul: profile.longHaul === true,
        input: {
          wish: "",
          cleared: ["budget"],
          overrides: {
            origins: [origin],
            destinationMode: profile.destinationMode,
            minNights: profile.nights[0],
            maxNights: profile.nights[1],
            ...(profile.month ? { targetMonth: profile.month } : {}),
            ...window,
            exploreScope: profile.scope,
            ...(profile.beaches ? { exploreInterest: "beaches" as const } : {}),
            ...(profile.minTemperatureC !== undefined ? { minTemperatureC: profile.minTemperatureC } : {}),
            directOnly: false,
            weekendOnly: false,
            avoidEarlyFlights: false,
            intent: "value",
            purpose: "discovery",
            skipCatalogue: true,
            maxResults: 40,
            assumptions: [],
          },
        },
      };
    }),
  );
}
