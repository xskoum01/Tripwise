import type { AccommodationPresetId } from "@/lib/accommodation/booking";
import type { BaggageOption, OriginAirport } from "@/lib/search/types";

/**
 * Travel preferences — pure model, migration and how they turn into search
 * defaults. Preferences are *defaults* for the intelligent search and trip
 * planning only; anything the user states in a search wins, and the shared
 * discovery catalogue never reads them.
 */
export type Preferences = {
  version: 2;
  /** Default departure airports for the intelligent search. */
  defaultOrigins: OriginAirport[];
  /** Default number of adults (cost estimates, airline and Booking.com links, search). */
  adults: number;
  /** Pre-select the "Jen přímé lety" search filter (can be switched off per search). */
  preferDirect: boolean;
  /** Rank departures before 7:00 lower in search results (a preference, not a filter). */
  avoidEarlyFlights: boolean;
  /** Baggage the search should prefer (results without it are ranked lower and flagged). */
  baggage: BaggageOption;
  /** Default accommodation style in the trip detail, cost estimate and Booking.com link. */
  accommodation: AccommodationPresetId;
};

type PreferencesV1 = { version: 1; defaultOrigins: OriginAirport[]; adults: number };

export const ORIGIN_OPTIONS: Array<{ code: OriginAirport; label: string }> = [
  { code: "PRG", label: "Praha" },
  { code: "PED", label: "Pardubice" },
  { code: "BRQ", label: "Brno" },
  { code: "OSR", label: "Ostrava" },
  { code: "VIE", label: "Vídeň" },
  { code: "BTS", label: "Bratislava" },
  { code: "KTW", label: "Katovice" },
];

export const BAGGAGE_OPTIONS: Array<{ id: BaggageOption; label: string; hint: string }> = [
  { id: "backpack", label: "Jen batoh", hint: "malé zavazadlo pod sedadlo" },
  { id: "cabin", label: "Příruční kufr", hint: "do kabiny" },
  { id: "checked", label: "Odbavené zavazadlo", hint: "do podpalubí" },
];

export const ACCOMMODATION_OPTIONS: Array<{ id: AccommodationPresetId; label: string; hint: string }> = [
  { id: "budget", label: "Úsporně", hint: "nejlevnější dobře hodnocené" },
  { id: "value", label: "Nejlepší poměr", hint: "cena a kvalita v rovnováze" },
  { id: "premium", label: "Komfort", hint: "vyšší standard" },
];

export const DEFAULT_PREFERENCES: Preferences = {
  version: 2,
  defaultOrigins: ["PRG", "VIE"],
  adults: 2,
  preferDirect: false,
  avoidEarlyFlights: false,
  baggage: "backpack",
  accommodation: "value",
};

const ORIGINS = new Set(ORIGIN_OPTIONS.map((o) => o.code));
const BAGGAGE = new Set(BAGGAGE_OPTIONS.map((o) => o.id));
const ACCOMMODATION = new Set(ACCOMMODATION_OPTIONS.map((o) => o.id));

function origins(value: unknown): OriginAirport[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const valid = value.filter((code): code is OriginAirport => ORIGINS.has(code));
  return valid.length > 0 ? valid : DEFAULT_PREFERENCES.defaultOrigins;
}

function adults(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(8, Math.max(1, Math.round(value))) : undefined;
}

/**
 * Reads any stored version: version 1 (airports + adults) keeps its values and
 * gets the new defaults; unknown or broken data gives undefined.
 */
export function migratePreferences(value: unknown): Preferences | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Partial<Preferences> | PreferencesV1;
  const o = origins(v.defaultOrigins);
  const a = adults(v.adults);
  if (!o || a === undefined) return undefined;
  if (v.version === 1) return { ...DEFAULT_PREFERENCES, defaultOrigins: o, adults: a };
  if (v.version !== 2) return undefined;
  const p = v as Partial<Preferences>;
  return {
    version: 2,
    defaultOrigins: o,
    adults: a,
    preferDirect: typeof p.preferDirect === "boolean" ? p.preferDirect : DEFAULT_PREFERENCES.preferDirect,
    avoidEarlyFlights: typeof p.avoidEarlyFlights === "boolean" ? p.avoidEarlyFlights : DEFAULT_PREFERENCES.avoidEarlyFlights,
    baggage: p.baggage && BAGGAGE.has(p.baggage) ? p.baggage : DEFAULT_PREFERENCES.baggage,
    accommodation: p.accommodation && ACCOMMODATION.has(p.accommodation) ? p.accommodation : DEFAULT_PREFERENCES.accommodation,
  };
}

/**
 * Defaults a new search starts from. The wish text and advanced filters are
 * applied on top of these by the search engine (explicit input wins).
 */
export function searchDefaults(preferences: Preferences): {
  origins: OriginAirport[];
  adults: number;
  baggage: BaggageOption;
  avoidEarlyFlights: boolean;
  directOnlyFilter: boolean;
} {
  return {
    origins: preferences.defaultOrigins.length > 0 ? preferences.defaultOrigins : DEFAULT_PREFERENCES.defaultOrigins,
    adults: preferences.adults,
    baggage: preferences.baggage,
    avoidEarlyFlights: preferences.avoidEarlyFlights,
    directOnlyFilter: preferences.preferDirect,
  };
}
