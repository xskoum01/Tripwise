/**
 * World regions of destinations (pure, client-safe).
 *
 * Derived on the fly from the (Czech) country name — nothing new is stored on
 * catalogue offers, so existing catalogue JSON keeps working. A few airports
 * belong to a different region than their country (Cancún is a Caribbean beach
 * destination, mainland Mexico is not), those are listed explicitly.
 */

export type WorldRegion =
  | "europe"
  | "north-africa"
  | "middle-east"
  | "asia"
  | "indian-ocean"
  | "africa"
  | "north-america"
  | "caribbean"
  | "latin-america"
  | "oceania";

export const REGION_LABEL: Record<WorldRegion, string> = {
  europe: "Evropa",
  "north-africa": "severní Afrika",
  "middle-east": "Blízký východ",
  asia: "Asie",
  "indian-ocean": "Indický oceán",
  africa: "Afrika",
  "north-america": "Severní Amerika",
  caribbean: "Karibik",
  "latin-america": "Latinská Amerika",
  oceania: "Oceánie",
};

const REGION_COUNTRIES: Record<WorldRegion, string[]> = {
  europe: [
    "Albánie", "Andorra", "Belgie", "Bělorusko", "Bosna a Hercegovina", "Bulharsko", "Černá Hora", "Česko", "Dánsko", "Estonsko", "Faerské ostrovy",
    "Finsko", "Francie", "Gibraltar", "Chorvatsko", "Irsko", "Island", "Itálie", "Kanárské ostrovy", "Kosovo", "Kypr", "Lichtenštejnsko", "Litva",
    "Lotyšsko", "Lucembursko", "Maďarsko", "Malta", "Moldavsko", "Monako", "Německo", "Nizozemsko", "Norsko", "Polsko", "Portugalsko", "Rakousko",
    "Rumunsko", "Rusko", "Řecko", "San Marino", "Severní Makedonie", "Slovensko", "Slovinsko", "Srbsko", "Španělsko", "Švédsko", "Švýcarsko",
    "Svalbard a Jan Mayen", "Turecko", "Ukrajina", "Velká Británie",
  ],
  "north-africa": ["Egypt", "Maroko", "Tunisko", "Alžírsko", "Kapverdy"],
  "middle-east": [
    "Izrael", "Jordánsko", "Libanon", "Spojené arabské emiráty", "Omán", "Katar", "Bahrajn", "Kuvajt", "Saúdská Arábie", "Gruzie", "Arménie", "Ázerbájdžán",
  ],
  asia: [
    "Thajsko", "Vietnam", "Kambodža", "Laos", "Malajsie", "Singapur", "Indonésie", "Filipíny", "Japonsko", "Jižní Korea", "Čína", "Hongkong", "Macao",
    "Tchaj-wan", "Indie", "Nepál", "Mongolsko", "Kazachstán", "Uzbekistán", "Kyrgyzstán", "Myanmar",
  ],
  "indian-ocean": ["Maledivy", "Srí Lanka", "Mauricius", "Seychely", "Réunion", "Madagaskar"],
  africa: ["Tanzanie", "Keňa", "Jihoafrická republika", "Namibie", "Etiopie", "Senegal", "Ghana", "Nigérie", "Uganda", "Rwanda"],
  "north-america": ["Spojené státy", "Kanada", "Mexiko", "Grónsko"],
  caribbean: [
    "Kuba", "Dominikánská republika", "Jamajka", "Bahamy", "Barbados", "Svatá Lucie", "Grenada", "Dominika", "Portoriko", "Aruba", "Curaçao",
    "Antigua a Barbuda", "Guadeloupe", "Martinik", "Trinidad a Tobago",
  ],
  "latin-america": ["Brazílie", "Argentina", "Chile", "Peru", "Kolumbie", "Ekvádor", "Kostarika", "Panama", "Uruguay", "Bolívie", "Guatemala"],
  oceania: ["Austrálie", "Nový Zéland", "Fidži", "Francouzská Polynésie"],
};

/** Airports whose holiday region differs from their country's region. */
const AIRPORT_REGION: Record<string, WorldRegion> = { CUN: "caribbean", ZNZ: "indian-ocean" };

const COUNTRY_REGION = new Map<string, WorldRegion>(
  (Object.entries(REGION_COUNTRIES) as Array<[WorldRegion, string[]]>).flatMap(([region, countries]) => countries.map((country) => [country.toLowerCase(), region] as [string, WorldRegion])),
);

/** Every country with a known region (Czech names), e.g. for destination pickers. */
export function knownCountries(): string[] {
  return Object.values(REGION_COUNTRIES).flat();
}

/** Region of a Czech country name (as produced by `toCzechCountry`), if known. */
export function regionOfCountry(country: string | undefined): WorldRegion | undefined {
  if (!country) return undefined;
  return COUNTRY_REGION.get(country.trim().toLowerCase());
}

/**
 * Rough region from coordinates — fallback for destinations whose country is
 * unknown. Only the two answers the UI needs are reliable: Europe vs. not.
 */
export function regionOfCoordinates(coords: { lat: number; lng: number } | undefined): WorldRegion | undefined {
  if (!coords) return undefined;
  const { lat, lng } = coords;
  if (lat >= 35 && lat <= 72 && lng >= -25 && lng <= 40) return "europe";
  if (lng <= -30) return lat >= 24 ? "north-america" : lat >= 10 && lng >= -90 ? "caribbean" : "latin-america";
  if (lat < 0 && lng >= 110) return "oceania";
  if (lng >= 60) return "asia";
  if (lat >= 12 && lng >= 34) return "middle-east";
  if (lat >= 20) return "north-africa";
  return "africa";
}

export function regionOfDestination(code: string, country: string | undefined, coords?: { lat: number; lng: number }): WorldRegion | undefined {
  return AIRPORT_REGION[code] ?? regionOfCountry(country) ?? regionOfCoordinates(coords);
}

/** Regions that are long-haul from Central Europe whatever the exact airport. */
export const LONG_HAUL_REGIONS: ReadonlySet<WorldRegion> = new Set<WorldRegion>(["asia", "indian-ocean", "africa", "north-america", "caribbean", "latin-america", "oceania"]);

/**
 * Illustrative per-person flight budgets (CZK) — a soft policy for ranking and
 * highlighting long-haul offers, never a hard filter on discovery.
 */
export const SOFT_FLIGHT_BUDGET_CZK: Partial<Record<WorldRegion, number>> = {
  "middle-east": 7000,
  asia: 16000,
  "indian-ocean": 16000,
  africa: 16000,
  "north-america": 14000,
  caribbean: 18000,
  "latin-america": 18000,
  oceania: 25000,
};
