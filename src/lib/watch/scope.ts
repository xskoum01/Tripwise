import { toCzechCountry } from "@/lib/destinations/countries";
import { regionOfCountry } from "@/lib/destinations/regions";
import { regionOfOffer } from "@/lib/discovery/geography";
import type { CatalogueOffer } from "@/lib/discovery/types";
import type { GeoScope } from "./model";

/**
 * Geographic scope of watch rules: Europe or "exotic" (anything known to lie
 * outside Europe). Reuses the discovery region helpers, so a rule's scope
 * means the same as the catalogue filter "Evropa / Exotika". Unknown region =
 * undefined (never treated as a match).
 */

type KnownScope = Exclude<GeoScope, "world">;
const toScope = (region: string | undefined): KnownScope | undefined => (region === undefined ? undefined : region === "europe" ? "europe" : "exotic");

export function scopeOfOffer(offer: Pick<CatalogueOffer, "destinationCode" | "country">): KnownScope | undefined {
  return toScope(regionOfOffer({ destinationCode: offer.destinationCode, country: toCzechCountry(offer.country) }));
}

export function scopeOfCountry(country: string | undefined): KnownScope | undefined {
  return toScope(regionOfCountry(toCzechCountry(country)));
}

export const SCOPE_LABEL: Record<GeoScope, string> = { world: "Kamkoli na světě", europe: "Evropa", exotic: "Exotika (mimo Evropu)" };
