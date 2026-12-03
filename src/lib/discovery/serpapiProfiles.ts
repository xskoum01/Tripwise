import type { DestinationMode, OriginAirport, SearchTripsInput } from "@/lib/search/types";

/**
 * Discovery profiles for the SerpApi-backed catalogue scan. Each profile ×
 * departure airport is one Google Travel Explore search (1 credit unless
 * cached). Profiles can be enabled/disabled with DISCOVERY_SERPAPI_PROFILES
 * (comma-separated ids) and refreshed individually from the administration page.
 */

export type DiscoveryProfileId = "cheap-europe" | "weekend" | "beach" | "warm" | "regional" | "last-minute" | "summer";

export type DiscoveryProfile = {
  id: DiscoveryProfileId;
  label: string;
  description: string;
  origins: OriginAirport[];
  destinationMode: DestinationMode;
  nights: [number, number];
  scope: "europe" | "world";
  beaches?: boolean;
  minTemperatureC?: number;
  /** Fixed month (1–12); Explore only covers the next 6 months. */
  month?: number;
  /** Departure within this many days from today. */
  withinDays?: number;
};

export const DISCOVERY_PROFILES: DiscoveryProfile[] = [
  { id: "cheap-europe", label: "Nejlevnější Evropa", description: "Nejlevnější týdenní výlety po Evropě", origins: ["PRG", "VIE"], destinationMode: "any", nights: [5, 10], scope: "europe" },
  { id: "weekend", label: "Víkendy", description: "Prodloužené víkendy (2–4 noci)", origins: ["PRG", "VIE"], destinationMode: "any", nights: [1, 4], scope: "europe" },
  { id: "beach", label: "K moři", description: "Plážové destinace", origins: ["PRG", "VIE"], destinationMode: "sea", nights: [5, 10], scope: "world", beaches: true },
  { id: "warm", label: "Za teplem", description: "Destinace s průměrem 20 °C a víc", origins: ["PRG"], destinationMode: "warm", nights: [5, 10], scope: "world", minTemperatureC: 20 },
  { id: "regional", label: "Regionální letiště", description: "Lety z Brna, Pardubic, Katovic a Bratislavy", origins: ["BRQ", "PED", "KTW", "BTS"], destinationMode: "any", nights: [5, 10], scope: "world" },
  { id: "last-minute", label: "Last minute", description: "Odlety v nejbližších 3 týdnech", origins: ["PRG", "VIE"], destinationMode: "any", nights: [1, 10], scope: "europe", withinDays: 21 },
  { id: "summer", label: "Letní dovolená", description: "Červenec u moře", origins: ["PRG", "VIE"], destinationMode: "sea", nights: [5, 10], scope: "world", beaches: true, month: 7 },
];

export function enabledProfiles(env: NodeJS.ProcessEnv = process.env): DiscoveryProfile[] {
  const list = env.DISCOVERY_SERPAPI_PROFILES?.split(",").map((s) => s.trim()).filter(Boolean);
  return list && list.length > 0 ? DISCOVERY_PROFILES.filter((p) => list.includes(p.id)) : DISCOVERY_PROFILES;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type DiscoveryStep = { id: string; profileId: DiscoveryProfileId; label: string; input: SearchTripsInput };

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
