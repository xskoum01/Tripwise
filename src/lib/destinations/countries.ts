/**
 * Country name localisation.
 *
 * Providers return country names in different languages (Ryanair's fare finder
 * mostly in English, the Tripwise registry in Czech). Everything shown in the UI
 * must be Czech, so all country names pass through `toCzechCountry`.
 */

const ENGLISH_TO_CZECH: Record<string, string> = {
  albania: "Albánie",
  austria: "Rakousko",
  belgium: "Belgie",
  "bosnia & herzegovina": "Bosna a Hercegovina",
  "bosnia and herzegovina": "Bosna a Hercegovina",
  bulgaria: "Bulharsko",
  croatia: "Chorvatsko",
  cyprus: "Kypr",
  "czech republic": "Česko",
  czechia: "Česko",
  denmark: "Dánsko",
  egypt: "Egypt",
  estonia: "Estonsko",
  finland: "Finsko",
  france: "Francie",
  georgia: "Gruzie",
  germany: "Německo",
  greece: "Řecko",
  hungary: "Maďarsko",
  iceland: "Island",
  ireland: "Irsko",
  israel: "Izrael",
  italy: "Itálie",
  jordan: "Jordánsko",
  latvia: "Lotyšsko",
  lithuania: "Litva",
  luxembourg: "Lucembursko",
  malta: "Malta",
  montenegro: "Černá Hora",
  morocco: "Maroko",
  netherlands: "Nizozemsko",
  "north macedonia": "Severní Makedonie",
  norway: "Norsko",
  poland: "Polsko",
  portugal: "Portugalsko",
  romania: "Rumunsko",
  serbia: "Srbsko",
  slovakia: "Slovensko",
  slovenia: "Slovinsko",
  spain: "Španělsko",
  sweden: "Švédsko",
  switzerland: "Švýcarsko",
  turkey: "Turecko",
  türkiye: "Turecko",
  "united kingdom": "Velká Británie",
  uk: "Velká Británie",
  ukraine: "Ukrajina",
};

export function toCzechCountry(country: string | undefined): string {
  if (!country) return "";
  return ENGLISH_TO_CZECH[country.trim().toLowerCase()] ?? country;
}
