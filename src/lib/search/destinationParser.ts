import { allDestinationProfiles } from "@/lib/destinations/profiles";
import type { RegionScope } from "./regionScopes";

/**
 * Finds a specific destination ("do Říma", "Malaga", "z Lisabonu", "Bali"),
 * a destination country ("v Itálii", "do Thajska") or a world region ("Asie",
 * "Karibik", "exotika") in a Czech wish. Precedence: city → country with a few
 * main airports (→ Google Flights) → country area (→ Explore) → world region
 * (→ Explore region scope). Handles common declension by stem matching; short
 * names use explicit forms so that e.g. "Porto" does not match "Portugalsko".
 */

export type ParsedDestination = { codes: string[]; cities: string[]; areaId?: string; areaLabel?: string; scope?: RegionScope };

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9\s-]/g, " ");
}

/** Explicit declension forms for short or irregular city names. */
const EXPLICIT_FORMS: Record<string, string[]> = {
  rim: ["rim", "rima", "rime", "rimu"],
  porto: ["porto", "porta", "portu"],
  malta: ["malta", "malty", "malte", "maltu"],
  nice: ["nice", "nici", "nizza"],
  pisa: ["pisa", "pisy", "pise", "pisu"],
  faro: ["faro", "fara", "faru"],
  bari: ["bari"],
  oslo: ["oslo", "osla", "oslu"],
  riga: ["riga", "rigy", "rize", "rigu"],
  kos: ["kos", "kosu"],
  benatky: ["benatky", "benatek", "benatkach", "benatkam"],
  ateny: ["ateny", "aten", "atenach", "atenam"],
  pafos: ["pafos", "pafosu"],
  milan: ["milan", "milana", "milane", "milanu"],
  tokio: ["tokio", "tokia", "tokiu"],
  osaka: ["osaka", "osaky", "osace", "osaku"],
  mauricius: ["mauricius", "mauriciu", "mauricia"],
  "new york": ["new york", "new yorku", "newyork", "newyorku"],
  "punta cana": ["punta cana", "punta canu", "punta cane", "punta cany"],
  "ko samui": ["ko samui", "koh samui"],
};

/**
 * Long-haul countries a traveller names instead of a city — resolved to their
 * main leisure airports (max 3, Google Flights takes several arrival airports).
 */
const COUNTRY_DESTINATIONS: Array<{ label: string; codes: string[]; stems?: string[]; forms?: string[] }> = [
  { label: "Thajsko", codes: ["BKK", "HKT"], stems: ["thajsk"] },
  { label: "Srí Lanka", codes: ["CMB"], forms: ["sri lanka", "sri lanky", "sri lance", "sri lanku", "srilanka", "srilanky"] },
  { label: "Japonsko", codes: ["NRT", "HND", "KIX"], stems: ["japonsk"] },
  { label: "Mexiko", codes: ["CUN", "MEX"], stems: ["mexik"] },
  { label: "Omán", codes: ["MCT"], forms: ["oman", "omanu"] },
  { label: "Vietnam", codes: ["HAN", "SGN"], stems: ["vietnam"] },
  { label: "Indonésie", codes: ["DPS"], stems: ["indones"] },
  { label: "Dominikánská republika", codes: ["PUJ"], stems: ["dominikan"] },
  { label: "Kuba", codes: ["HAV"], forms: ["kuba", "kuby", "kube", "kubu"] },
  { label: "Spojené arabské emiráty", codes: ["DXB", "AUH"], forms: ["emiraty", "emiratu", "emiratech", "sae"] },
];

/** World regions → Explore region scope (no single airport). */
const REGION_WORDS: Array<{ scope: RegionScope; stems?: string[]; forms?: string[] }> = [
  { scope: "southeast-asia", forms: ["jihovychodni asie", "jihovychodni asii", "jihovychodni asii"] },
  { scope: "middle-east", forms: ["blizky vychod", "blizkem vychode", "blizkeho vychodu", "blizky vychod"] },
  { scope: "indian-ocean", forms: ["indicky ocean", "indickem oceanu", "indicky oceanu"] },
  { scope: "caribbean", stems: ["karib"] },
  { scope: "asia", stems: ["asijsk"], forms: ["asie", "asii"] },
  { scope: "north-america", stems: ["americ", "amerik"], forms: ["usa", "spojene staty", "spojenych statu", "spojenych statech", "kanada", "kanady", "kanade"] },
  { scope: "africa", stems: ["afrik", "afric"] },
  { scope: "oceania", stems: ["australi", "oceani"], forms: ["novy zeland", "novem zelandu"] },
  { scope: "exotic", stems: ["exoti"] },
];

const AREAS: Array<{ stems: string[]; id: string; label: string }> = [
  { stems: ["itali"], id: "/m/03rjj", label: "Itálie" },
  { stems: ["spanel"], id: "/m/06mkj", label: "Španělsko" },
  { stems: ["recko", "recka", "recku"], id: "/m/035qy", label: "Řecko" },
  { stems: ["portugal"], id: "/m/05r4w", label: "Portugalsko" },
  { stems: ["chorvat"], id: "/m/01pj7", label: "Chorvatsko" },
  { stems: ["franci"], id: "/m/0f8l9c", label: "Francie" },
  { stems: ["kypr"], id: "/m/01ppq", label: "Kypr" },
  { stems: ["turec", "turek"], id: "/m/01znc_", label: "Turecko" },
  { stems: ["egypt"], id: "/m/02k54", label: "Egypt" },
  { stems: ["britani", "angli"], id: "/m/07ssc", label: "Velká Británie" },
];

type CityMatcher = { city: string; codes: string[]; forms?: string[]; stem?: string };

let matchers: CityMatcher[] | undefined;

function buildMatchers(): CityMatcher[] {
  const byCity = new Map<string, string[]>();
  for (const profile of allDestinationProfiles()) {
    const codes = byCity.get(profile.city) ?? [];
    codes.push(profile.code);
    byCity.set(profile.city, codes);
  }
  return [...byCity.entries()].map(([city, codes]) => {
    const key = normalize(city).trim();
    if (EXPLICIT_FORMS[key]) return { city, codes, forms: EXPLICIT_FORMS[key] };
    if (key.includes(" ")) return { city, codes, forms: [key] };
    const stem = key.replace(/[aeiouy]+$/, "");
    return stem.length >= 5 ? { city, codes, stem } : { city, codes, forms: [key] };
  });
}

export function parseDestinations(wish: string): ParsedDestination {
  matchers ??= buildMatchers();
  const text = ` ${normalize(wish)} `;
  const words = text.split(/\s+/).filter(Boolean);

  const found: Array<{ index: number; m: CityMatcher }> = [];
  for (const m of matchers) {
    let index = -1;
    if (m.forms) {
      for (const form of m.forms) {
        const i = form.includes(" ") ? text.indexOf(` ${form} `) : words.indexOf(form);
        if (i >= 0) index = index < 0 ? i : Math.min(index, i);
      }
    } else if (m.stem) {
      index = words.findIndex((w) => w.startsWith(m.stem!));
    }
    if (index >= 0) found.push({ index, m });
  }
  found.sort((a, b) => a.index - b.index);

  // Primary airport of each city first, then the remaining airports (max 3 for Google Flights).
  const codes: string[] = [];
  for (const { m } of found) if (!codes.includes(m.codes[0])) codes.push(m.codes[0]);
  for (const { m } of found) for (const code of m.codes) if (!codes.includes(code)) codes.push(code);

  if (found.length > 0) return { codes: codes.slice(0, 3), cities: found.map((f) => f.m.city) };

  const mentions = (entry: { stems?: string[]; forms?: string[] }) =>
    (entry.forms ?? []).some((form) => (form.includes(" ") ? text.includes(` ${form} `) : words.includes(form))) ||
    (entry.stems ?? []).some((stem) => words.some((w) => w.startsWith(stem)));

  const country = COUNTRY_DESTINATIONS.find(mentions);
  if (country) return { codes: country.codes.slice(0, 3), cities: [country.label] };

  const area = AREAS.find((a) => words.some((w) => a.stems.some((s) => w.startsWith(s))));
  if (area) return { codes: [], cities: [], areaId: area.id, areaLabel: area.label };

  const region = REGION_WORDS.find(mentions);
  return { codes: [], cities: [], scope: region?.scope };
}
