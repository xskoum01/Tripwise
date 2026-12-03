import { getDestinationProfile } from "@/lib/destinations/profiles";
import { originName } from "@/lib/format/czech";

/**
 * URL slugs for places. Pure and client-safe.
 *
 * Names come from the existing destination metadata (Czech). Public URLs use
 * the international (English) city name, so the few Czech exonyms that differ
 * are mapped below; every other name is just transliterated (Málaga → malaga).
 */

/** Lowercase, ASCII, hyphen-separated; never empty for non-empty input with letters/digits. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[łŁ]/g, "l")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Czech exonyms whose transliteration differs from the international name
// (key = slugified Czech name). Not a translation dictionary: names that are
// the same in both languages (Barcelona, Málaga, Split…) need no entry.
const EXONYMS: Record<string, string> = {
  praha: "prague",
  viden: "vienna",
  katovice: "katowice",
  valencie: "valencia",
  sevilla: "seville",
  lisabon: "lisbon",
  rim: "rome",
  janov: "genoa",
  benatky: "venice",
  terst: "trieste",
  florencie: "florence",
  neapol: "naples",
  pariz: "paris",
  brusel: "brussels",
  londyn: "london",
  hamburk: "hamburg",
  mnichov: "munich",
  "frankfurt-nad-mohanem": "frankfurt",
  "kolin-nad-rynem": "cologne",
  curych: "zurich",
  zeneva: "geneva",
  basilej: "basel",
  kodan: "copenhagen",
  helsinky: "helsinki",
  krakov: "krakow",
  varsava: "warsaw",
  vratislav: "wroclaw",
  lublan: "ljubljana",
  zahreb: "zagreb",
  belehrad: "belgrade",
  sofie: "sofia",
  bukurest: "bucharest",
  kluz: "cluj-napoca",
  temesvar: "timisoara",
  ateny: "athens",
  solun: "thessaloniki",
  rhodos: "rhodes",
  korfu: "corfu",
  larnaka: "larnaca",
  pafos: "paphos",
  "sarm-as-sajch": "sharm-el-sheikh",
  marrakes: "marrakesh",
  fes: "fez",
  kyjev: "kyiv",
  "ho-ci-minovo-mesto": "ho-chi-minh-city",
};

/** Slug of a city name in any language (Řím → rome, Málaga → malaga). */
export function citySlug(name: string): string {
  const slug = slugify(name);
  return EXONYMS[slug] ?? slug;
}

/**
 * Slug of an airport's city from its IATA code: departure airports first,
 * then the destination metadata. Unknown airports fall back to the code.
 */
export function placeSlug(code: string): string {
  const upper = code.toUpperCase();
  const origin = originName(upper);
  const name = origin !== upper ? origin : getDestinationProfile(upper).city;
  return citySlug(name) || slugify(upper) || "trip";
}
