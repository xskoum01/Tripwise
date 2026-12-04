import { toCzechCountry } from "@/lib/destinations/countries";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { regionOfCountry, regionOfDestination, type WorldRegion } from "@/lib/destinations/regions";
import { regionOfOffer } from "@/lib/discovery/geography";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { REGION_SCOPES } from "@/lib/search/regionScopes";
import type { GeoScope, WatchDestination } from "./model";

/**
 * Geographic scope of watch rules. Built on the discovery region
 * classification (`regionOfOffer` / `regionOfDestination`), so "Evropa" means
 * the same as the catalogue filter and the narrower world regions of an
 * intelligent search ("Karibik", "Blízký východ") mean the same as in search
 * (`REGION_SCOPES`). Continents only regroup those regions. An unknown region
 * is never treated as a match.
 */

type Continent = "europe" | "asia" | "africa" | "north-america" | "south-america" | "oceania";

/** Indian Ocean islands that belong to Africa (the rest — Maldives, Sri Lanka — to Asia). */
const AFRICAN_ISLAND_COUNTRIES = new Set(["mauricius", "seychely", "réunion", "madagaskar", "tanzanie"]);

function continentOf(region: WorldRegion, country: string | undefined): Continent {
  switch (region) {
    case "europe":
      return "europe";
    case "north-africa":
    case "africa":
      return "africa";
    case "indian-ocean":
      return country && AFRICAN_ISLAND_COUNTRIES.has(country.trim().toLowerCase()) ? "africa" : "asia";
    case "middle-east":
    case "asia":
      return "asia";
    case "north-america":
    case "caribbean":
      return "north-america";
    case "latin-america":
      return "south-america";
    case "oceania":
      return "oceania";
  }
}

export type Place = { region?: WorldRegion; country?: string };

/** True / false when the place's region is known; undefined when it cannot be told. */
export function scopeIncludes(scope: GeoScope, place: Place): boolean | undefined {
  if (scope === "world") return true;
  const region = place.region;
  if (region === undefined) return undefined;
  switch (scope) {
    case "europe":
      return region === "europe";
    case "exotic":
      return region !== "europe";
    case "long-haul":
      return REGION_SCOPES.exotic.regions.includes(region);
    case "asia":
    case "africa":
    case "north-america":
    case "south-america":
    case "oceania":
      return continentOf(region, place.country) === scope;
    case "southeast-asia":
    case "indian-ocean":
    case "middle-east":
    case "caribbean":
      return REGION_SCOPES[scope].regions.includes(region);
    default:
      // An unknown stored scope never widens a rule.
      return undefined;
  }
}

export function placeOfOffer(offer: Pick<CatalogueOffer, "destinationCode" | "country">): Place {
  const country = toCzechCountry(offer.country);
  return { region: regionOfOffer({ destinationCode: offer.destinationCode, country }), country };
}

/** Places a destination of a rule can stand for (one per airport code, or its country). */
export function placesOfDestination(destination: WatchDestination): Place[] {
  if (destination.codes && destination.codes.length > 0) {
    return destination.codes.map((code) => {
      const profile = getDestinationProfile(code, { city: destination.city, country: destination.country });
      const country = profile.country || toCzechCountry(destination.country);
      return { region: regionOfDestination(code, country, profile.coords), country };
    });
  }
  const country = destination.country ? toCzechCountry(destination.country) : undefined;
  if (country) return [{ region: regionOfCountry(country), country }];
  return [];
}

/**
 * Destinations that can never match the scope (every known place lies
 * outside it), e.g. Sri Lanka with "Evropa". Unknown regions are not reported.
 */
export function destinationScopeConflicts(destinations: WatchDestination[], scope: GeoScope): WatchDestination[] {
  if (scope === "world") return [];
  return destinations.filter((destination) => {
    const places = placesOfDestination(destination);
    return places.length > 0 && places.every((place) => scopeIncludes(scope, place) === false);
  });
}

// ── Legacy two-way scope (drafts from an offer) ──────────────────────────────

type KnownScope = "europe" | "exotic";
const toScope = (region: string | undefined): KnownScope | undefined => (region === undefined ? undefined : region === "europe" ? "europe" : "exotic");

export function scopeOfOffer(offer: Pick<CatalogueOffer, "destinationCode" | "country">): KnownScope | undefined {
  return toScope(placeOfOffer(offer).region);
}

export function scopeOfCountry(country: string | undefined): KnownScope | undefined {
  return toScope(regionOfCountry(toCzechCountry(country)));
}

// ── Labels ───────────────────────────────────────────────────────────────────

export const SCOPE_LABEL: Record<GeoScope, string> = {
  world: "Celý svět",
  europe: "Evropa",
  exotic: "Mimo Evropu",
  asia: "Asie",
  africa: "Afrika",
  "north-america": "Severní Amerika",
  "south-america": "Jižní Amerika",
  oceania: "Oceánie",
  "southeast-asia": REGION_SCOPES["southeast-asia"].label,
  "indian-ocean": REGION_SCOPES["indian-ocean"].label,
  "middle-east": REGION_SCOPES["middle-east"].label,
  caribbean: REGION_SCOPES.caribbean.label,
  "long-haul": "Exotika (dálkové lety)",
};

/** Phrase for the summary sentence ("Hlídáme letenky … do Asie"). */
export const SCOPE_PHRASE: Record<GeoScope, string> = {
  world: "kamkoli na světě",
  europe: "po Evropě",
  exotic: "mimo Evropu",
  asia: "do Asie",
  africa: "do Afriky",
  "north-america": "do Severní Ameriky",
  "south-america": "do Jižní a Střední Ameriky",
  oceania: "do Oceánie",
  "southeast-asia": "do jihovýchodní Asie",
  "indian-ocean": "k Indickému oceánu",
  "middle-east": "na Blízký východ",
  caribbean: "do Karibiku",
  "long-haul": "do exotiky (dálkové lety)",
};

/** Options of the "Oblast" select; search-only regions are added when a rule already uses one. */
export const SCOPE_OPTIONS: GeoScope[] = ["world", "europe", "exotic", "asia", "africa", "north-america", "south-america", "oceania"];

/**
 * Maps the explore scope of an intelligent search to a watch scope — never
 * wider than the search: "Exotika" → "long-haul" (same regions); continents
 * may be narrower (see `GeoScope`); an unknown scope → "exotic" (the search
 * itself would not restrict it at all).
 */
export function scopeFromExplore(scope: string | undefined): GeoScope {
  switch (scope) {
    case undefined:
    case "world":
      return "world";
    case "exotic":
      return "long-haul";
    case "europe":
    case "asia":
    case "africa":
    case "north-america":
    case "oceania":
    case "southeast-asia":
    case "indian-ocean":
    case "middle-east":
    case "caribbean":
      return scope;
    default:
      return "exotic";
  }
}
