import type { BudgetType, DestinationMode } from "@/lib/search/types";

/**
 * Natural-language benchmark: reproducible Czech queries with the normalized
 * intent a human travel agent would derive. Dates resolve against
 * BENCHMARK_NOW (2026-12-04). Every expectation is a constraint the user
 * actually stated (or, for `budget: "default"`, a constraint they did NOT
 * state and that must therefore not be invented).
 *
 * An expectation listed in `orFlagged` passes when the request either applies
 * it or tells the user it cannot be applied (`unsupportedConstraints`) —
 * honest "not supported" instead of silently ignoring it.
 */

export const BENCHMARK_NOW = new Date("2026-12-04T09:00:00Z");

export type NlExpect = {
  origins?: string[];
  /** Every code must be among destinationCodes. */
  destinationCodes?: string[];
  exploreScope?: string;
  destinationArea?: string;
  destinationMode?: DestinationMode;
  dateFrom?: string;
  dateTo?: string;
  /** Acceptable nights after parsing (minNights–maxNights). */
  nights?: [number, number];
  /** "explicit" when the user gave the length. */
  durationExplicit?: boolean;
  /** A number, or "default" = no budget stated (European default / none for long-haul). */
  budget?: number | "default";
  budgetType?: BudgetType;
  adults?: number;
  directOnly?: boolean;
  maxStops?: number;
  avoidEarlyFlights?: boolean;
  minTemperatureC?: number;
  intent?: "cheapest" | "value" | "comfort" | "weekend";
  /** Weekday constraint (0 = Sunday … 6 = Saturday). */
  departWeekday?: number;
  returnWeekday?: number;
  /** Return must land by this local time on the return day ("HH:MM"). */
  returnBy?: string;
  /** Earliest departure time ("HH:MM"). */
  departAfter?: string;
};

export type NlCase = {
  id: string;
  query: string;
  style: "short" | "conversational" | "detailed" | "no-diacritics" | "typo" | "multi" | "explicit" | "flexible";
  scenario: "broad" | "airports" | "city" | "beach" | "long-haul" | "dates" | "comfort" | "budget";
  expect: NlExpect;
  /** Keys of `expect` that may instead be reported as unsupported. */
  orFlagged?: Array<keyof NlExpect>;
};

export const NL_CASES: NlCase[] = [
  // ── Broad ────────────────────────────────────────────────────────────────
  { id: "broad-cheap", query: "Kamkoliv levně", style: "short", scenario: "broad", expect: { origins: ["PRG", "VIE"], budget: "default", destinationMode: "any" } },
  { id: "broad-holiday", query: "Někam na dovolenou", style: "short", scenario: "broad", expect: { budget: "default", destinationMode: "any" } },
  { id: "broad-spring", query: "Levné letenky na jaře", style: "short", scenario: "broad", expect: { dateFrom: "2027-03-01", dateTo: "2027-05-31", budget: "default" } },
  { id: "broad-surprise", query: "Překvap mě nějakým zajímavým výletem", style: "conversational", scenario: "broad", expect: { budget: "default", destinationMode: "any" } },
  { id: "broad-cheapest-sane", query: "Co nejlevněji, ale bez šílených přestupů", style: "conversational", scenario: "budget", expect: { intent: "cheapest", maxStops: 1, budget: "default" } },

  // ── Airports ─────────────────────────────────────────────────────────────
  { id: "air-ped", query: "Z Pardubic kamkoliv", style: "short", scenario: "airports", expect: { origins: ["PED"], budget: "default" } },
  { id: "air-brq-prg", query: "Z Brna nebo Prahy", style: "short", scenario: "airports", expect: { origins: ["BRQ", "PRG"], budget: "default" } },
  { id: "air-vie-warm", query: "Z Vídně někam za teplem", style: "conversational", scenario: "airports", expect: { origins: ["VIE"], destinationMode: "warm", minTemperatureC: 18, budget: "default" } },
  { id: "air-openjaw", query: "Odlet z Prahy, návrat klidně do Vídně", style: "conversational", scenario: "airports", expect: { origins: ["PRG", "VIE"], budget: "default" } },
  { id: "air-bts-nodia", query: "z bratislavy nekam k mori", style: "no-diacritics", scenario: "airports", expect: { origins: ["BTS"], destinationMode: "sea", budget: "default" } },
  { id: "air-ostrava", query: "Odlet z Ostravy v březnu", style: "short", scenario: "airports", expect: { origins: ["OSR"], dateFrom: "2027-03-01", dateTo: "2027-03-31", budget: "default" } },

  // ── City breaks ──────────────────────────────────────────────────────────
  { id: "city-rome-2n", query: "Do Říma na dvě noci", style: "short", scenario: "city", expect: { destinationCodes: ["FCO"], nights: [2, 2], durationExplicit: true, budget: "default" } },
  { id: "city-bcn-long-weekend", query: "Na prodloužený víkend do Barcelony", style: "short", scenario: "city", expect: { destinationCodes: ["BCN"], nights: [2, 4], budget: "default" } },
  { id: "city-weekend-2500", query: "Někam na víkend do 2500 Kč", style: "short", scenario: "city", expect: { budget: 2500, budgetType: "flight", nights: [1, 4] } },
  { id: "city-fri-sun", query: "Odlet v pátek a návrat v neděli", style: "explicit", scenario: "city", expect: { departWeekday: 5, returnWeekday: 0, budget: "default" }, orFlagged: ["departWeekday", "returnWeekday"] },
  { id: "city-rim-nodia", query: "vikend v rime", style: "no-diacritics", scenario: "city", expect: { destinationCodes: ["FCO"], nights: [1, 4], budget: "default" } },
  { id: "city-paris-typo", query: "Do Paříže na 3 noce v únoru", style: "explicit", scenario: "city", expect: { nights: [3, 3], dateFrom: "2027-02-01", dateTo: "2027-02-28", budget: "default" } },

  // ── Beach ────────────────────────────────────────────────────────────────
  { id: "beach-week-june", query: "Na týden k moři v červnu", style: "short", scenario: "beach", expect: { destinationMode: "sea", nights: [6, 8], dateFrom: "2027-06-01", dateTo: "2027-06-30", budget: "default" } },
  { id: "beach-5-8", query: "K moři na 5 až 8 nocí", style: "explicit", scenario: "beach", expect: { destinationMode: "sea", nights: [5, 8], durationExplicit: true, budget: "default" } },
  { id: "beach-25c", query: "Někam, kde bude přes 25 stupňů", style: "conversational", scenario: "beach", expect: { minTemperatureC: 25, budget: "default" } },
  { id: "beach-direct", query: "K moři bez přestupu", style: "short", scenario: "beach", expect: { destinationMode: "sea", directOnly: true, budget: "default" } },
  { id: "beach-for-two", query: "Levná dovolená u moře pro dva", style: "conversational", scenario: "beach", expect: { destinationMode: "sea", adults: 2, budget: "default" } },
  { id: "beach-typo", query: "k mořy na tyden v cervenci", style: "typo", scenario: "beach", expect: { nights: [6, 8], dateFrom: "2027-07-01", dateTo: "2027-07-31", budget: "default" } },

  // ── Long-haul ────────────────────────────────────────────────────────────
  { id: "lh-srilanka", query: "Na Srí Lanku na dva týdny", style: "short", scenario: "long-haul", expect: { destinationCodes: ["CMB"], nights: [13, 15], budget: "default" } },
  { id: "lh-asia-12k", query: "Do Asie do 12000 Kč", style: "short", scenario: "long-haul", expect: { exploreScope: "asia", budget: 12000, budgetType: "flight" } },
  { id: "lh-feb-exotic", query: "V únoru někam do exotiky", style: "short", scenario: "long-haul", expect: { exploreScope: "exotic", dateFrom: "2027-02-01", dateTo: "2027-02-28", budget: "default" } },
  { id: "lh-thai-14-21", query: "Thajsko na 14 až 21 nocí", style: "explicit", scenario: "long-haul", expect: { destinationCodes: ["BKK"], nights: [14, 21], durationExplicit: true, budget: "default" } },
  { id: "lh-world", query: "Kamkoliv na světě za výhodnou cenu", style: "conversational", scenario: "long-haul", expect: { exploreScope: "world", budget: "default" } },
  { id: "lh-bali-nodia", query: "bali v breznu na 10 noci", style: "no-diacritics", scenario: "long-haul", expect: { destinationCodes: ["DPS"], nights: [10, 10], dateFrom: "2027-03-01", dateTo: "2027-03-31", budget: "default" } },

  // ── Dates ────────────────────────────────────────────────────────────────
  { id: "date-10-20-june", query: "Od 10. do 20. června", style: "explicit", scenario: "dates", expect: { dateFrom: "2027-06-10", dateTo: "2027-06-20", nights: [10, 10], budget: "default" } },
  { id: "date-sunday-evening", query: "Nejpozději zpět v neděli večer", style: "explicit", scenario: "dates", expect: { returnWeekday: 0, budget: "default" }, orFlagged: ["returnWeekday"] },
  { id: "date-turn-june-july", query: "Na přelomu června a července", style: "flexible", scenario: "dates", expect: { dateFrom: "2027-06-24", dateTo: "2027-07-07", budget: "default" } },
  { id: "date-any-feb", query: "Kdykoliv během února", style: "flexible", scenario: "dates", expect: { dateFrom: "2027-02-01", dateTo: "2027-02-28", budget: "default" } },
  { id: "date-early-summer", query: "Na začátku léta", style: "flexible", scenario: "dates", expect: { dateFrom: "2027-06-01", dateTo: "2027-06-30", budget: "default" } },
  { id: "date-range-dash", query: "Barcelona 12.–15. března", style: "explicit", scenario: "dates", expect: { destinationCodes: ["BCN"], dateFrom: "2027-03-12", dateTo: "2027-03-15", nights: [3, 3], budget: "default" } },
  { id: "date-mid-may", query: "V polovině května k moři na 4 noci", style: "detailed", scenario: "dates", expect: { destinationMode: "sea", dateFrom: "2027-05-11", dateTo: "2027-05-20", nights: [4, 4], budget: "default" } },

  // ── Comfort ──────────────────────────────────────────────────────────────
  { id: "comf-direct-only", query: "Pouze přímé lety", style: "short", scenario: "comfort", expect: { directOnly: true, budget: "default" } },
  { id: "comf-no-early", query: "Nechci odlétat brzy ráno", style: "conversational", scenario: "comfort", expect: { avoidEarlyFlights: true, budget: "default" } },
  { id: "comf-max-1-stop", query: "Maximálně jeden přestup", style: "explicit", scenario: "comfort", expect: { maxStops: 1, budget: "default" } },
  { id: "comf-max-1-stop-digit", query: "Do Lisabonu max 1 přestup", style: "explicit", scenario: "comfort", expect: { destinationCodes: ["LIS"], maxStops: 1, budget: "default" } },
  { id: "comf-friday-after-work", query: "Odlet v pátek po práci", style: "conversational", scenario: "comfort", expect: { departWeekday: 5, departAfter: "16:00", budget: "default" }, orFlagged: ["departWeekday", "departAfter"] },
  { id: "comf-prime-nodia", query: "jen prime lety do milana", style: "no-diacritics", scenario: "comfort", expect: { directOnly: true, budget: "default" } },

  // ── Budget ───────────────────────────────────────────────────────────────
  { id: "bud-flight-3000", query: "Letenka do 3000 Kč", style: "short", scenario: "budget", expect: { budget: 3000, budgetType: "flight" } },
  { id: "bud-trip-10000", query: "Celý výlet do 10000 Kč", style: "short", scenario: "budget", expect: { budget: 10000, budgetType: "total" } },
  { id: "bud-two-20000", query: "Dovolená pro dva do 20000 Kč", style: "conversational", scenario: "budget", expect: { adults: 2, budget: 10000, budgetType: "total" } },
  { id: "bud-space-thousands", query: "K moři do 4 000 Kč za letenku", style: "detailed", scenario: "budget", expect: { destinationMode: "sea", budget: 4000, budgetType: "flight" } },
  // ── Held-out variants (written after the first fixes, not tuned against) ──
  { id: "held-wife-vienna", query: "s manželkou na prodloužený víkend do Vídně", style: "conversational", scenario: "airports", expect: { origins: ["PRG", "VIE"], adults: 2, nights: [2, 4], budget: "default" } },
  { id: "held-brno-one-stop", query: "Odlet z Brna nejvýš s jedním přestupem", style: "conversational", scenario: "comfort", expect: { origins: ["BRQ"], maxStops: 1, budget: "default" } },
  { id: "held-greece-party", query: "Dovolená v Řecku pro 4 osoby do 60 000 Kč celkem", style: "detailed", scenario: "budget", expect: { destinationArea: "Řecko", adults: 4, budget: 15000, budgetType: "total" } },
  { id: "held-milan-exact", query: "Víkend v Miláně 14.–16. února", style: "explicit", scenario: "dates", expect: { destinationCodes: ["MXP"], dateFrom: "2027-02-14", dateTo: "2027-02-16", nights: [2, 2], budget: "default" } },
  { id: "held-summer-greece-nodia", query: "v lete do recka bez prestupu do 4000", style: "no-diacritics", scenario: "beach", expect: { destinationArea: "Řecko", dateFrom: "2027-06-01", dateTo: "2027-08-31", directOnly: true, budget: 4000, budgetType: "flight" } },
  { id: "held-thu-mon", query: "Odlet ve čtvrtek, návrat v pondělí", style: "explicit", scenario: "dates", expect: { departWeekday: 4, returnWeekday: 1, budget: "default" }, orFlagged: ["departWeekday", "returnWeekday"] },
  { id: "bud-multi", query: "Z Vídně na 4 noci k moři v květnu do 3500 Kč, jen přímé lety", style: "multi", scenario: "budget", expect: { origins: ["VIE"], nights: [4, 4], destinationMode: "sea", dateFrom: "2027-05-01", dateTo: "2027-05-31", budget: 3500, directOnly: true } },
];
