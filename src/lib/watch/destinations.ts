import { toCzechCountry } from "@/lib/destinations/countries";
import { allDestinationProfiles, getDestinationProfile } from "@/lib/destinations/profiles";
import { knownCountries } from "@/lib/destinations/regions";
import { parseDestinations } from "@/lib/search/destinationParser";
import type { WatchDestination } from "./model";

/**
 * Destination picker of the watch form: cities, countries and airport codes
 * from the same destination data the search and the catalogue use
 * (destination profiles, the world-region country list) plus the wish parser
 * for declined forms ("do Barcelony", "na Srí Lanku"). Pure, client-safe.
 */

export type DestinationOption = { key: string; kind: "city" | "country" | "airport"; label: string; hint: string; value: WatchDestination; terms: string[] };

export const normalizePlace = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

let cache: DestinationOption[] | undefined;

export function destinationOptions(): DestinationOption[] {
  if (cache) return cache;
  const byCity = new Map<string, { city: string; country: string; codes: string[] }>();
  for (const profile of allDestinationProfiles()) {
    const country = toCzechCountry(profile.country);
    const key = `${profile.city}|${country}`;
    const entry = byCity.get(key) ?? { city: profile.city, country, codes: [] };
    if (!entry.codes.includes(profile.code)) entry.codes.push(profile.code);
    byCity.set(key, entry);
  }
  const cities: DestinationOption[] = [...byCity.values()].map(({ city, country, codes }) => ({
    key: `city:${city}|${country}`,
    kind: "city",
    label: city,
    hint: `${country} · ${codes.join(", ")}`,
    value: { label: city, codes, city, country },
    terms: [normalizePlace(city)],
  }));
  const countryNames = new Set<string>([...knownCountries(), ...[...byCity.values()].map((c) => c.country).filter(Boolean)]);
  const countries: DestinationOption[] = [...countryNames].map((country) => ({
    key: `country:${country}`,
    kind: "country",
    label: country,
    hint: "celá země",
    value: { label: country, country },
    terms: [normalizePlace(country)],
  }));
  const airports: DestinationOption[] = allDestinationProfiles().map((profile) => {
    const country = toCzechCountry(profile.country);
    return {
      key: `airport:${profile.code}`,
      kind: "airport",
      label: profile.code,
      hint: `letiště · ${profile.city}, ${country}`,
      // Only this airport (no `city`: other airports of the city do not match).
      value: { label: `${profile.city} (${profile.code})`, codes: [profile.code], country },
      terms: [profile.code.toLowerCase()],
    };
  });
  cache = [...cities, ...countries, ...airports];
  return cache;
}

const RANK: Record<DestinationOption["kind"], number> = { city: 0, country: 1, airport: 2 };

/** Suggestions for typed text: exact airport code first, then names starting with the text, then words starting with it. */
export function searchDestinations(query: string, limit = 8): DestinationOption[] {
  const q = normalizePlace(query);
  if (q.length < 2) return [];
  const scored: Array<{ option: DestinationOption; score: number }> = [];
  for (const option of destinationOptions()) {
    if (option.kind === "airport") {
      if (q.length === 3 && option.terms[0] === q) scored.push({ option, score: -1 });
      continue;
    }
    const term = option.terms[0];
    if (term === q) scored.push({ option, score: 0 + RANK[option.kind] / 10 });
    else if (term.startsWith(q)) scored.push({ option, score: 1 + RANK[option.kind] / 10 });
    else if (term.split(" ").some((word) => word.startsWith(q))) scored.push({ option, score: 2 + RANK[option.kind] / 10 });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.option.label.localeCompare(b.option.label, "cs"))
    .slice(0, limit)
    .map((s) => s.option);
}

/**
 * Turns typed text into a destination: an exact name or airport code, else
 * the wish parser (declined city or country names). Undefined = not
 * recognised — the form says so instead of guessing.
 */
export function resolveDestinationText(text: string): WatchDestination | undefined {
  const q = normalizePlace(text);
  if (!q) return undefined;
  const exact = searchDestinations(text, 20).find((option) => option.terms[0] === q);
  if (exact) return exact.value;
  const parsed = parseDestinations(text);
  const countries = new Set(knownCountries());
  if (parsed.cities.length > 0) {
    const first = parsed.cities[0];
    if (countries.has(first)) return { label: first, country: first };
    const codes = parsed.codes.filter((code) => getDestinationProfile(code).city === first);
    const country = toCzechCountry(getDestinationProfile(codes[0] ?? parsed.codes[0]).country);
    return { label: first, codes: codes.length > 0 ? codes : parsed.codes, city: first, country: country || undefined };
  }
  if (parsed.areaLabel) return { label: parsed.areaLabel, country: parsed.areaLabel };
  return undefined;
}

/** Same destination (for de-duplicating tags). */
export function sameDestination(a: WatchDestination, b: WatchDestination): boolean {
  return normalizePlace(a.label) === normalizePlace(b.label) && (a.country ?? "") === (b.country ?? "");
}
