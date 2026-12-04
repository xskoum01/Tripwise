import type { DestinationMode } from "@/lib/search/types";

/**
 * Long-haul destinations Tripwise knows by name (pure data, no imports of
 * other destination modules — shared by the search registry and the display
 * profiles). Deliberately compact: classics a Czech traveller would type
 * ("Bali", "Dubaj", "do New Yorku"). Unknown airports returned by a provider
 * still work through the provider's own city/country names.
 */
export type LongHaulDestination = {
  code: string;
  city: string;
  country: string;
  modes: DestinationMode[];
  lat: number;
  lng: number;
  wikiTitle?: string;
  airportNote?: string;
};

export const LONG_HAUL_DESTINATIONS: LongHaulDestination[] = [
  { code: "DXB", city: "Dubaj", country: "Spojené arabské emiráty", modes: ["sea", "warm", "cityBreak"], lat: 25.2, lng: 55.27 },
  { code: "AUH", city: "Abú Dhabí", country: "Spojené arabské emiráty", modes: ["sea", "warm", "cityBreak"], lat: 24.45, lng: 54.38, wikiTitle: "Abú Zabí" },
  { code: "DOH", city: "Dauhá", country: "Katar", modes: ["warm", "cityBreak"], lat: 25.29, lng: 51.53 },
  { code: "MCT", city: "Maskat", country: "Omán", modes: ["sea", "warm", "cityBreak"], lat: 23.59, lng: 58.41 },
  { code: "BKK", city: "Bangkok", country: "Thajsko", modes: ["warm", "cityBreak"], lat: 13.76, lng: 100.5 },
  { code: "HKT", city: "Phuket", country: "Thajsko", modes: ["sea", "warm"], lat: 7.88, lng: 98.39 },
  { code: "USM", city: "Ko Samui", country: "Thajsko", modes: ["sea", "warm"], lat: 9.51, lng: 100.01 },
  { code: "DPS", city: "Bali", country: "Indonésie", modes: ["sea", "warm"], lat: -8.65, lng: 115.22, airportNote: "letiště Denpasar" },
  { code: "SIN", city: "Singapur", country: "Singapur", modes: ["warm", "cityBreak"], lat: 1.35, lng: 103.82 },
  { code: "KUL", city: "Kuala Lumpur", country: "Malajsie", modes: ["warm", "cityBreak"], lat: 3.14, lng: 101.69 },
  { code: "HAN", city: "Hanoj", country: "Vietnam", modes: ["cityBreak"], lat: 21.03, lng: 105.85 },
  { code: "SGN", city: "Ho Či Minovo Město", country: "Vietnam", modes: ["warm", "cityBreak"], lat: 10.82, lng: 106.63 },
  { code: "NRT", city: "Tokio", country: "Japonsko", modes: ["cityBreak"], lat: 35.68, lng: 139.69, airportNote: "letiště Narita" },
  { code: "HND", city: "Tokio", country: "Japonsko", modes: ["cityBreak"], lat: 35.68, lng: 139.69, airportNote: "letiště Haneda" },
  { code: "KIX", city: "Ósaka", country: "Japonsko", modes: ["cityBreak"], lat: 34.69, lng: 135.5 },
  { code: "ICN", city: "Soul", country: "Jižní Korea", modes: ["cityBreak"], lat: 37.57, lng: 126.98 },
  { code: "HKG", city: "Hongkong", country: "Hongkong", modes: ["cityBreak"], lat: 22.32, lng: 114.17 },
  { code: "DEL", city: "Dillí", country: "Indie", modes: ["cityBreak"], lat: 28.61, lng: 77.21 },
  { code: "BOM", city: "Bombaj", country: "Indie", modes: ["cityBreak", "sea"], lat: 19.08, lng: 72.88 },
  { code: "MLE", city: "Maledivy", country: "Maledivy", modes: ["sea", "warm"], lat: 4.18, lng: 73.51, airportNote: "letiště Male" },
  { code: "CMB", city: "Kolombo", country: "Srí Lanka", modes: ["sea", "warm", "cityBreak"], lat: 6.93, lng: 79.86 },
  { code: "MRU", city: "Mauricius", country: "Mauricius", modes: ["sea", "warm"], lat: -20.16, lng: 57.5 },
  { code: "SEZ", city: "Seychely", country: "Seychely", modes: ["sea", "warm"], lat: -4.68, lng: 55.49, airportNote: "ostrov Mahé" },
  { code: "ZNZ", city: "Zanzibar", country: "Tanzanie", modes: ["sea", "warm"], lat: -6.17, lng: 39.2 },
  { code: "JFK", city: "New York", country: "Spojené státy", modes: ["cityBreak"], lat: 40.71, lng: -74.01, airportNote: "letiště JFK" },
  { code: "EWR", city: "New York", country: "Spojené státy", modes: ["cityBreak"], lat: 40.71, lng: -74.01, airportNote: "letiště Newark" },
  { code: "BOS", city: "Boston", country: "Spojené státy", modes: ["cityBreak"], lat: 42.36, lng: -71.06 },
  { code: "MIA", city: "Miami", country: "Spojené státy", modes: ["sea", "warm", "cityBreak"], lat: 25.76, lng: -80.19 },
  { code: "LAX", city: "Los Angeles", country: "Spojené státy", modes: ["cityBreak", "sea"], lat: 34.05, lng: -118.24 },
  { code: "SFO", city: "San Francisco", country: "Spojené státy", modes: ["cityBreak"], lat: 37.77, lng: -122.42 },
  { code: "ORD", city: "Chicago", country: "Spojené státy", modes: ["cityBreak"], lat: 41.88, lng: -87.63 },
  { code: "YYZ", city: "Toronto", country: "Kanada", modes: ["cityBreak"], lat: 43.65, lng: -79.38 },
  { code: "MEX", city: "Ciudad de México", country: "Mexiko", modes: ["cityBreak"], lat: 19.43, lng: -99.13 },
  { code: "CUN", city: "Cancún", country: "Mexiko", modes: ["sea", "warm"], lat: 21.16, lng: -86.85 },
  { code: "PUJ", city: "Punta Cana", country: "Dominikánská republika", modes: ["sea", "warm"], lat: 18.58, lng: -68.4 },
  { code: "HAV", city: "Havana", country: "Kuba", modes: ["sea", "warm", "cityBreak"], lat: 23.11, lng: -82.37 },
];
