import { getDestinationInfo, getDestinationModes } from "@/lib/search/destinations";
import type { DestinationMode } from "@/lib/search/types";
import { toCzechCountry } from "./countries";
import { LONG_HAUL_DESTINATIONS } from "./longHaulDestinations";

/**
 * Destination profiles used by the presentation layer (cards, detail pages,
 * catalogue categories, weather lookups and photo resolution).
 *
 * The search engine keeps its own authoritative registry (`DESTINATION_REGISTRY`)
 * for matching. This module only adds *display* data on top of it: Czech city
 * names without airport suffixes, coordinates for weather and a Wikipedia title
 * for photo lookup. Unknown airports fall back to the registry and finally to
 * whatever the provider returned.
 */

export type DestinationCategory = "sea" | "city" | "warm";

export type DestinationCoordinates = { lat: number; lng: number };

export type DestinationProfile = {
  code: string;
  city: string;
  country: string;
  categories: DestinationCategory[];
  coords?: DestinationCoordinates;
  /** Czech Wikipedia article title used to look up a representative photo. */
  wikiTitle?: string;
  /** Short note shown next to the destination, e.g. which airport serves it. */
  airportNote?: string;
  /**
   * Leisure appeal for highlighting (not for search matching):
   * 3 = iconic / seaside holiday, 2 = good city break, 1 = mostly practical
   * or regional connection (e.g. Košice from Prague).
   */
  appeal: 1 | 2 | 3;
};

// Iconic cities and sea/sun destinations — preferred in highlights.
const TOP_APPEAL = new Set([
  "AGP", "ALC", "BCN", "VLC", "SVQ", "MAD", "PMI", "IBZ", "TFS", "LPA", "ACE", "FUE",
  "LIS", "OPO", "FAO", "FNC",
  "FCO", "CIA", "VCE", "TSF", "FLR", "PSA", "NAP", "BRI", "BDS", "CTA", "PMO", "CAG", "AHO", "OLB", "MXP", "BGY",
  "NCE", "MRS", "CDG", "ORY", "BVA", "BIQ", "AMS",
  "STN", "LTN", "LGW", "LHR", "SEN", "EDI", "DUB", "CPH", "ARN", "OSL",
  "SPU", "DBV", "ZAD", "PUY", "TIV",
  "ATH", "JTR", "JMK", "CHQ", "HER", "RHO", "CFU", "KGS", "ZTH", "PVK", "KLX", "SKG",
  "LCA", "PFO", "MLA", "AYT", "DLM", "IST", "SAW", "HRG", "RMF", "SSH", "RAK", "AGA", "TLV", "AMM", "TBS", "KUT",
  // Long-haul classics
  "DXB", "MCT", "BKK", "HKT", "USM", "DPS", "SIN", "HAN", "SGN", "NRT", "HND", "KIX", "ICN", "HKG",
  "MLE", "CMB", "MRU", "SEZ", "ZNZ", "JFK", "EWR", "MIA", "LAX", "SFO", "CUN", "PUJ", "HAV",
]);

// Practical or regional hops that rarely make a "trip worth catching".
const LOW_APPEAL = new Set(["KSC", "BTS", "OSR", "PED", "BRQ", "PRG", "VIE", "KTW", "WMI", "LCJ", "POZ", "EIN", "NRN", "HHN", "WRO", "CRL", "TSR", "IAS", "SKP", "BNX", "TGD", "ZAZ"]);

function appealFor(code: string): 1 | 2 | 3 {
  if (TOP_APPEAL.has(code)) return 3;
  if (LOW_APPEAL.has(code)) return 1;
  return 2;
}

/** Approximate coordinates of the supported departure airports. */
const ORIGIN_COORDS: Record<string, DestinationCoordinates> = {
  PRG: { lat: 50.1, lng: 14.26 },
  VIE: { lat: 48.11, lng: 16.57 },
  BRQ: { lat: 49.15, lng: 16.69 },
  PED: { lat: 50.01, lng: 15.74 },
  BTS: { lat: 48.17, lng: 17.21 },
  OSR: { lat: 49.7, lng: 18.11 },
  KTW: { lat: 50.47, lng: 19.08 },
};

/** Great-circle distance (km) between a departure airport and a destination, if both are known. */
export function distanceFromOriginKm(origin: string, destinationCode: string): number | undefined {
  const a = ORIGIN_COORDS[origin];
  const b = PROFILE_BY_CODE.get(destinationCode)?.coords;
  if (!a || !b) return undefined;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)));
}

type Row = [
  code: string,
  city: string,
  country: string,
  modes: DestinationMode[],
  lat: number,
  lng: number,
  extra?: { wikiTitle?: string; airportNote?: string },
];

// Display data for destinations reachable from CZ / SK / AT / PL origins.
// Coordinates are approximate airport/city positions — precise enough for weather.
const ROWS: Row[] = [
  // Spain & Canaries & Balearics
  ["AGP", "Málaga", "Španělsko", ["sea", "warm", "cityBreak"], 36.72, -4.42],
  ["ALC", "Alicante", "Španělsko", ["sea", "warm"], 38.35, -0.48],
  ["BCN", "Barcelona", "Španělsko", ["sea", "warm", "cityBreak"], 41.39, 2.17],
  ["GRO", "Girona", "Španělsko", ["cityBreak"], 41.98, 2.82, { airportNote: "letiště Girona, ~1 h z Barcelony" }],
  ["REU", "Reus", "Španělsko", ["sea"], 41.15, 1.11, { airportNote: "pobřeží Costa Daurada" }],
  ["VLC", "Valencie", "Španělsko", ["sea", "cityBreak"], 39.47, -0.38, { wikiTitle: "Valencie" }],
  ["MAD", "Madrid", "Španělsko", ["cityBreak"], 40.42, -3.70],
  ["SVQ", "Sevilla", "Španělsko", ["cityBreak", "warm"], 37.39, -5.98],
  ["XRY", "Jerez de la Frontera", "Španělsko", ["sea", "warm"], 36.69, -6.14],
  ["SDR", "Santander", "Španělsko", ["sea", "cityBreak"], 43.46, -3.81],
  ["PMI", "Mallorca", "Španělsko", ["sea", "warm"], 39.57, 2.65],
  ["IBZ", "Ibiza", "Španělsko", ["sea", "warm"], 38.91, 1.43],
  ["TFS", "Tenerife", "Španělsko", ["sea", "warm"], 28.05, -16.57],
  ["LPA", "Gran Canaria", "Španělsko", ["sea", "warm"], 27.93, -15.39],
  ["ACE", "Lanzarote", "Španělsko", ["sea", "warm"], 28.95, -13.61],
  ["FUE", "Fuerteventura", "Španělsko", ["sea", "warm"], 28.45, -13.86],
  // Portugal
  ["LIS", "Lisabon", "Portugalsko", ["sea", "cityBreak"], 38.72, -9.14],
  ["OPO", "Porto", "Portugalsko", ["cityBreak"], 41.15, -8.61],
  ["FAO", "Faro", "Portugalsko", ["sea", "warm"], 37.02, -7.93, { airportNote: "brána do Algarve" }],
  ["FNC", "Madeira", "Portugalsko", ["sea", "warm"], 32.65, -16.91],
  // Italy
  ["FCO", "Řím", "Itálie", ["cityBreak"], 41.90, 12.50, { airportNote: "letiště Fiumicino" }],
  ["CIA", "Řím", "Itálie", ["cityBreak"], 41.90, 12.50, { airportNote: "letiště Ciampino" }],
  ["BGY", "Bergamo", "Itálie", ["cityBreak"], 45.70, 9.67, { airportNote: "~50 min do Milána" }],
  ["MXP", "Milán", "Itálie", ["cityBreak"], 45.46, 9.19, { airportNote: "letiště Malpensa" }],
  ["LIN", "Milán", "Itálie", ["cityBreak"], 45.46, 9.19, { airportNote: "letiště Linate" }],
  ["TRN", "Turín", "Itálie", ["cityBreak"], 45.07, 7.69],
  ["GOA", "Janov", "Itálie", ["sea", "cityBreak"], 44.41, 8.93],
  ["VCE", "Benátky", "Itálie", ["cityBreak", "sea"], 45.44, 12.33],
  ["TSF", "Treviso", "Itálie", ["cityBreak"], 45.67, 12.24, { airportNote: "~40 min do Benátek" }],
  ["TRS", "Terst", "Itálie", ["sea", "cityBreak"], 45.65, 13.78],
  ["BLQ", "Bologna", "Itálie", ["cityBreak"], 44.49, 11.34],
  ["FLR", "Florencie", "Itálie", ["cityBreak"], 43.77, 11.26],
  ["PSA", "Pisa", "Itálie", ["cityBreak"], 43.72, 10.40, { airportNote: "blízko Florencie i Cinque Terre" }],
  ["NAP", "Neapol", "Itálie", ["sea", "cityBreak"], 40.85, 14.27],
  ["PSR", "Pescara", "Itálie", ["sea"], 42.46, 14.21],
  ["BRI", "Bari", "Itálie", ["sea", "cityBreak"], 41.12, 16.87],
  ["BDS", "Brindisi", "Itálie", ["sea"], 40.63, 17.94, { airportNote: "brána do Apulie" }],
  ["CTA", "Catania", "Itálie", ["sea", "warm"], 37.50, 15.09, { wikiTitle: "Katánie" }],
  ["PMO", "Palermo", "Itálie", ["sea", "warm", "cityBreak"], 38.12, 13.36],
  ["CAG", "Cagliari", "Itálie", ["sea", "warm"], 39.22, 9.11],
  ["AHO", "Alghero", "Itálie", ["sea"], 40.56, 8.32],
  ["OLB", "Olbia", "Itálie", ["sea"], 40.92, 9.50],
  // Calabria / western Sicily (served from Bratislava; coordinates of the towns)
  ["SUF", "Lamezia Terme", "Itálie", ["sea", "warm"], 38.97, 16.31, { airportNote: "Kalábrie, ~1 h do Tropey" }],
  ["TPS", "Trapani", "Itálie", ["sea", "warm"], 38.02, 12.51, { airportNote: "letiště Trapani-Marsala, západní Sicílie" }],
  // France / Benelux
  ["NCE", "Nice", "Francie", ["sea", "cityBreak"], 43.70, 7.27],
  ["MRS", "Marseille", "Francie", ["sea", "cityBreak"], 43.30, 5.37],
  ["CDG", "Paříž", "Francie", ["cityBreak"], 48.86, 2.35, { airportNote: "letiště Charles de Gaulle" }],
  ["ORY", "Paříž", "Francie", ["cityBreak"], 48.86, 2.35, { airportNote: "letiště Orly" }],
  ["BVA", "Paříž", "Francie", ["cityBreak"], 48.86, 2.35, { airportNote: "letiště Beauvais, ~1,5 h do centra" }],
  ["LYS", "Lyon", "Francie", ["cityBreak"], 45.76, 4.84],
  ["BOD", "Bordeaux", "Francie", ["cityBreak"], 44.84, -0.58],
  ["NTE", "Nantes", "Francie", ["cityBreak"], 47.22, -1.55],
  ["BIQ", "Biarritz", "Francie", ["sea"], 43.48, -1.56],
  ["AMS", "Amsterdam", "Nizozemsko", ["cityBreak"], 52.37, 4.90],
  ["EIN", "Eindhoven", "Nizozemsko", ["cityBreak"], 51.44, 5.47],
  ["BRU", "Brusel", "Belgie", ["cityBreak"], 50.85, 4.35],
  ["CRL", "Brusel", "Belgie", ["cityBreak"], 50.85, 4.35, { airportNote: "letiště Charleroi, ~1 h do Bruselu" }],
  // UK & Ireland
  ["STN", "Londýn", "Velká Británie", ["cityBreak"], 51.51, -0.13, { airportNote: "letiště Stansted" }],
  ["LTN", "Londýn", "Velká Británie", ["cityBreak"], 51.51, -0.13, { airportNote: "letiště Luton" }],
  ["LGW", "Londýn", "Velká Británie", ["cityBreak"], 51.51, -0.13, { airportNote: "letiště Gatwick" }],
  ["LHR", "Londýn", "Velká Británie", ["cityBreak"], 51.51, -0.13, { airportNote: "letiště Heathrow" }],
  ["SEN", "Londýn", "Velká Británie", ["cityBreak"], 51.51, -0.13, { airportNote: "letiště Southend" }],
  ["EDI", "Edinburgh", "Velká Británie", ["cityBreak"], 55.95, -3.19],
  ["GLA", "Glasgow", "Velká Británie", ["cityBreak"], 55.86, -4.25],
  ["BFS", "Belfast", "Velká Británie", ["cityBreak"], 54.60, -5.93, { airportNote: "Severní Irsko" }],
  ["MAN", "Manchester", "Velká Británie", ["cityBreak"], 53.48, -2.24],
  ["BRS", "Bristol", "Velká Británie", ["cityBreak"], 51.45, -2.59],
  ["DUB", "Dublin", "Irsko", ["cityBreak"], 53.35, -6.26],
  // Germany / Switzerland / Nordics / Baltics
  ["BER", "Berlín", "Německo", ["cityBreak"], 52.52, 13.40],
  ["HAM", "Hamburk", "Německo", ["cityBreak"], 53.55, 9.99],
  ["MUC", "Mnichov", "Německo", ["cityBreak"], 48.14, 11.58],
  ["FRA", "Frankfurt nad Mohanem", "Německo", ["cityBreak"], 50.11, 8.68],
  ["CGN", "Kolín nad Rýnem", "Německo", ["cityBreak"], 50.94, 6.96],
  ["DUS", "Düsseldorf", "Německo", ["cityBreak"], 51.23, 6.78],
  ["ZRH", "Curych", "Švýcarsko", ["cityBreak"], 47.38, 8.54],
  ["GVA", "Ženeva", "Švýcarsko", ["cityBreak"], 46.20, 6.14],
  ["BSL", "Basilej", "Švýcarsko", ["cityBreak"], 47.56, 7.59],
  ["CPH", "Kodaň", "Dánsko", ["cityBreak"], 55.68, 12.57],
  ["ARN", "Stockholm", "Švédsko", ["cityBreak"], 59.33, 18.07],
  ["OSL", "Oslo", "Norsko", ["cityBreak"], 59.91, 10.75],
  ["HEL", "Helsinky", "Finsko", ["cityBreak"], 60.17, 24.94],
  ["TLL", "Tallinn", "Estonsko", ["cityBreak"], 59.44, 24.75],
  ["RIX", "Riga", "Lotyšsko", ["cityBreak"], 56.95, 24.11],
  ["VNO", "Vilnius", "Litva", ["cityBreak"], 54.69, 25.28],
  // Central & Eastern Europe, Balkans
  ["BUD", "Budapešť", "Maďarsko", ["cityBreak"], 47.50, 19.04],
  ["KRK", "Krakov", "Polsko", ["cityBreak"], 50.06, 19.94],
  ["GDN", "Gdaňsk", "Polsko", ["cityBreak", "sea"], 54.35, 18.65],
  ["WAW", "Varšava", "Polsko", ["cityBreak"], 52.23, 21.01],
  ["WMI", "Varšava", "Polsko", ["cityBreak"], 52.23, 21.01, { airportNote: "letiště Modlin" }],
  ["WRO", "Vratislav", "Polsko", ["cityBreak"], 51.11, 17.03],
  ["POZ", "Poznaň", "Polsko", ["cityBreak"], 52.41, 16.93],
  ["KSC", "Košice", "Slovensko", ["cityBreak"], 48.72, 21.26],
  ["LJU", "Lublaň", "Slovinsko", ["cityBreak"], 46.06, 14.51],
  ["ZAG", "Záhřeb", "Chorvatsko", ["cityBreak"], 45.81, 15.98],
  ["SPU", "Split", "Chorvatsko", ["sea"], 43.51, 16.44],
  ["DBV", "Dubrovník", "Chorvatsko", ["sea"], 42.65, 18.09],
  ["ZAD", "Zadar", "Chorvatsko", ["sea"], 44.12, 15.23],
  ["PUY", "Pula", "Chorvatsko", ["sea"], 44.87, 13.85],
  ["RJK", "Rijeka", "Chorvatsko", ["sea"], 45.33, 14.44],
  ["BNX", "Banja Luka", "Bosna a Hercegovina", ["cityBreak"], 44.77, 17.19],
  ["SJJ", "Sarajevo", "Bosna a Hercegovina", ["cityBreak"], 43.86, 18.41],
  ["BEG", "Bělehrad", "Srbsko", ["cityBreak"], 44.79, 20.45],
  ["TGD", "Podgorica", "Černá Hora", ["cityBreak"], 42.44, 19.26],
  ["TIV", "Tivat", "Černá Hora", ["sea"], 42.43, 18.70],
  ["TIA", "Tirana", "Albánie", ["cityBreak"], 41.33, 19.82],
  ["SKP", "Skopje", "Severní Makedonie", ["cityBreak"], 42.00, 21.43],
  ["OHD", "Ohrid", "Severní Makedonie", ["cityBreak"], 41.12, 20.80],
  ["SOF", "Sofie", "Bulharsko", ["cityBreak"], 42.70, 23.32],
  ["VAR", "Varna", "Bulharsko", ["sea", "warm"], 43.21, 27.91],
  ["BOJ", "Burgas", "Bulharsko", ["sea", "warm"], 42.50, 27.47],
  ["OTP", "Bukurešť", "Rumunsko", ["cityBreak"], 44.43, 26.10],
  ["CLJ", "Kluž", "Rumunsko", ["cityBreak"], 46.77, 23.60, { wikiTitle: "Kluž" }],
  ["TSR", "Temešvár", "Rumunsko", ["cityBreak"], 45.75, 21.23],
  // Greece & Cyprus & Malta
  ["ATH", "Atény", "Řecko", ["sea", "warm", "cityBreak"], 37.98, 23.73],
  ["SKG", "Soluň", "Řecko", ["sea", "warm", "cityBreak"], 40.64, 22.94],
  ["JTR", "Santorini", "Řecko", ["sea", "warm"], 36.40, 25.48],
  ["JMK", "Mykonos", "Řecko", ["sea", "warm"], 37.45, 25.33],
  ["CHQ", "Chania", "Řecko", ["sea", "warm"], 35.51, 24.02, { airportNote: "Kréta" }],
  ["HER", "Heraklion", "Řecko", ["sea", "warm"], 35.34, 25.13, { airportNote: "Kréta", wikiTitle: "Iraklio" }],
  ["RHO", "Rhodos", "Řecko", ["sea", "warm"], 36.43, 28.22],
  ["CFU", "Korfu", "Řecko", ["sea", "warm"], 39.62, 19.92],
  ["KGS", "Kos", "Řecko", ["sea", "warm"], 36.89, 27.29],
  ["ZTH", "Zakynthos", "Řecko", ["sea", "warm"], 37.78, 20.90],
  ["PVK", "Preveza", "Řecko", ["sea", "warm"], 38.96, 20.75],
  ["KLX", "Kalamata", "Řecko", ["sea", "warm"], 37.04, 22.11],
  ["LCA", "Larnaka", "Kypr", ["sea", "warm"], 34.92, 33.63],
  ["PFO", "Pafos", "Kypr", ["sea", "warm"], 34.77, 32.42],
  ["MLA", "Malta", "Malta", ["sea", "warm", "cityBreak"], 35.90, 14.51],
  // Turkey, Middle East, North Africa, Caucasus
  ["AYT", "Antalya", "Turecko", ["sea", "warm"], 36.90, 30.70],
  ["DLM", "Dalaman", "Turecko", ["sea", "warm"], 36.71, 28.79],
  ["IST", "Istanbul", "Turecko", ["cityBreak"], 41.01, 28.98],
  ["SAW", "Istanbul", "Turecko", ["cityBreak"], 41.01, 28.98, { airportNote: "letiště Sabiha Gökçen" }],
  ["HRG", "Hurghada", "Egypt", ["sea", "warm"], 27.26, 33.81],
  ["RMF", "Marsa Alam", "Egypt", ["sea", "warm"], 25.07, 34.89],
  ["SSH", "Šarm aš-Šajch", "Egypt", ["sea", "warm"], 27.92, 34.33],
  ["RAK", "Marrákeš", "Maroko", ["cityBreak", "warm"], 31.63, -8.01],
  ["AGA", "Agadir", "Maroko", ["sea", "warm"], 30.42, -9.60],
  ["FEZ", "Fes", "Maroko", ["cityBreak", "warm"], 34.03, -5.00],
  ["TLV", "Tel Aviv", "Izrael", ["sea", "warm", "cityBreak"], 32.08, 34.78],
  ["AMM", "Ammán", "Jordánsko", ["cityBreak", "warm"], 31.95, 35.93],
  ["KUT", "Kutaisi", "Gruzie", ["cityBreak"], 42.27, 42.70],
  ["TBS", "Tbilisi", "Gruzie", ["cityBreak"], 41.72, 44.79],
];

const LONG_HAUL_ROWS: Row[] = LONG_HAUL_DESTINATIONS.map((d) => [d.code, d.city, d.country, d.modes, d.lat, d.lng, { wikiTitle: d.wikiTitle, airportNote: d.airportNote }]);

const PROFILE_BY_CODE = new Map<string, DestinationProfile>(
  [...ROWS, ...LONG_HAUL_ROWS].map(([code, city, country, modes, lat, lng, extra]) => [
    code,
    {
      code,
      city,
      country,
      categories: modesToCategories(modes),
      coords: { lat, lng },
      wikiTitle: extra?.wikiTitle ?? city,
      airportNote: extra?.airportNote,
      appeal: appealFor(code),
    },
  ]),
);

function modesToCategories(modes: DestinationMode[]): DestinationCategory[] {
  const categories = new Set<DestinationCategory>();
  for (const mode of modes) {
    if (mode === "sea") categories.add("sea");
    if (mode === "cityBreak") categories.add("city");
    if (mode === "warm") categories.add("warm");
  }
  return [...categories];
}

/**
 * Returns display data for an airport code. `fallback` is used for airports
 * that are neither in the display table nor in the search registry (e.g. a new
 * Ryanair route) — typically the provider's own city/country strings.
 */
export function getDestinationProfile(code: string, fallback?: { city?: string; country?: string }): DestinationProfile {
  const known = PROFILE_BY_CODE.get(code);
  if (known) return known;

  const registry = getDestinationInfo(code);
  const city = registry?.city ?? fallback?.city ?? code;
  return {
    code,
    city,
    country: toCzechCountry(registry?.country ?? fallback?.country),
    categories: modesToCategories(getDestinationModes(code)),
    wikiTitle: city,
    appeal: appealFor(code),
  };
}

export function getDestinationCoordinates(code: string): DestinationCoordinates | undefined {
  return PROFILE_BY_CODE.get(code)?.coords;
}

/** Coordinates of any known airport — departure airports included (destination table first). */
export function airportCoordinates(code: string): DestinationCoordinates | undefined {
  return PROFILE_BY_CODE.get(code)?.coords ?? ORIGIN_COORDS[code];
}

/** All destinations with display data (used by the wish parser). */
export function allDestinationProfiles(): DestinationProfile[] {
  return [...PROFILE_BY_CODE.values()];
}
