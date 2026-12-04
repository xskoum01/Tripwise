import { toCzechCountry } from "@/lib/destinations/countries";
import type { GeoScope } from "./model";

/**
 * Geographic scope of a destination for watch rules: Europe or "exotic"
 * (anything outside Europe). Deliberately small and local to the watch module;
 * derived from the (Czech) country name of the offer.
 */

const EUROPE = new Set(
  [
    "Albánie", "Andorra", "Belgie", "Bělorusko", "Bosna a Hercegovina", "Bulharsko", "Černá Hora", "Česko", "Dánsko", "Estonsko", "Faerské ostrovy", "Finsko",
    "Francie", "Gibraltar", "Chorvatsko", "Irsko", "Island", "Itálie", "Kosovo", "Kypr", "Lichtenštejnsko", "Litva", "Lotyšsko", "Lucembursko", "Maďarsko",
    "Malta", "Moldavsko", "Monako", "Německo", "Nizozemsko", "Norsko", "Polsko", "Portugalsko", "Rakousko", "Rumunsko", "Řecko", "San Marino",
    "Severní Makedonie", "Slovensko", "Slovinsko", "Srbsko", "Španělsko", "Švédsko", "Švýcarsko", "Turecko", "Ukrajina", "Velká Británie",
  ].map((name) => name.toLowerCase()),
);

/** "europe" / "exotic", or undefined when the country is unknown. */
export function scopeOfCountry(country: string | undefined): Exclude<GeoScope, "world"> | undefined {
  const name = toCzechCountry(country).trim().toLowerCase();
  if (!name) return undefined;
  return EUROPE.has(name) ? "europe" : "exotic";
}

export const SCOPE_LABEL: Record<GeoScope, string> = { world: "Kamkoli na světě", europe: "Evropa", exotic: "Exotika (mimo Evropu)" };
