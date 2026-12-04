import { parseDestinations } from "./destinationParser";
import { isLongHaulRequest } from "./longHaul";
import { resolveDurationPolicy, type DurationPolicy } from "./durationPolicy";
import { parseTripLength, type ParsedTripLength } from "./tripLength";
import { parseSchedule } from "./scheduleParser";
import { parseRelativeDeparture, withoutRelativeDeparture } from "./relativeDates";
import type { DatePrecision, DestinationMode, OriginAirport, TravelSearchRequest } from "./types";
import {
  detectUnsupported,
  parseAdults,
  parseBudget,
  parseExactDates,
  parseMaxStops,
  parseMinTemperature,
  parseSeason,
  UNSUPPORTED_LABELS,
  wantsCheapest,
  wantsDirectOnly,
  wantsNoEarlyFlights,
  wantsWorldwide,
} from "./wishConstraints";

export const defaultSearchRequest: TravelSearchRequest = {
  wish: "",
  origins: ["PRG", "VIE"],
  maxBudget: 7000,
  minNights: 3,
  maxNights: 5,
  baggage: "backpack",
  avoidEarlyFlights: false,
  directOnly: false,
  weekendOnly: false,
  destinationMode: "any",
  intent: "value",
  assumptions: [],
  unsupportedConstraints: [],
};

const DURATION_NOTE_PREFIX = "Délka cesty:";

function nightsText([lo, hi]: [number, number]) {
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

function durationNote(policy: DurationPolicy): string | undefined {
  if (policy.source === "explicit") return undefined;
  if (policy.source === "cleared") return undefined;
  if (policy.source === "weekend") {
    return `${DURATION_NOTE_PREFIX} „${policy.label}“ bereme jako ${nightsText(policy.ideal)} noci (nejvýš ${policy.acceptable[1]}).`;
  }
  return `${DURATION_NOTE_PREFIX} nezadaná — pro ${policy.label} preferujeme ${nightsText(policy.ideal)} nocí, zobrazíme i ${nightsText(policy.acceptable)}.`;
}

/**
 * Resolves the duration policy and writes its *acceptable* range into
 * minNights/maxNights. Explicit lengths are kept exactly as given.
 */
export function withDurationPolicy(
  request: TravelSearchRequest,
  options: { length?: ParsedTripLength; explicit?: boolean; cleared?: boolean; now?: Date } = {},
): TravelSearchRequest {
  const explicitNights: [number, number] | undefined =
    options.explicit && request.minNights !== undefined && request.maxNights !== undefined ? [request.minNights, request.maxNights] : undefined;
  const policy = resolveDurationPolicy({ ...request, longHaul: isLongHaulRequest(request) }, { length: options.length, explicitNights, cleared: options.cleared, now: options.now });
  const note = durationNote(policy);
  const assumptions = (request.assumptions ?? []).filter((item) => !item.startsWith(DURATION_NOTE_PREFIX));
  return {
    ...request,
    minNights: policy.acceptable[0],
    maxNights: policy.acceptable[1],
    durationSource: policy.source,
    durationPolicy: policy,
    assumptions: note ? [...assumptions, note] : assumptions,
  };
}

export function normalizeText(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Trip length phrase of a wish ("na dvě noci", "týden", "víkend"), if any. */
export function tripLengthFromWish(wish: string): ParsedTripLength | undefined {
  return parseTripLength(withoutRelativeDeparture(normalizeText(wish)));
}

const ORIGIN_NAMES: Array<[OriginAirport, string]> = [
  ["PRG", "praha|prahy|prg"],
  ["VIE", "viden|vidne|vienna|vie"],
  ["BTS", "bratislava|bratislavy|bts"],
  ["BRQ", "brno|brna|brq"],
  ["OSR", "ostrava|ostravy|osr"],
  ["PED", "pardubice|pardubic|ped"],
  ["KTW", "katovice|katovic|katowice|ktw"],
];

/**
 * Departure airports named in the wish. "do Vídně" is a destination, not a
 * departure — unless it is where the trip returns to ("návrat do Vídně").
 */
function inferOrigins(text: string) {
  const origins = new Set<OriginAirport>();
  for (const [code, names] of ORIGIN_NAMES) {
    for (const match of text.matchAll(new RegExp(`\\b(${names})\\b`, "g"))) {
      const before = text.slice(Math.max(0, (match.index ?? 0) - 40), match.index);
      const destination = /\bdo\s+$/.test(before) && !/\b(?:navrat\w*|zpet|zpatky|prilet\w*)\b[^,.;]*$/.test(before);
      if (!destination) origins.add(code);
    }
  }
  return [...origins];
}

// Normalized Czech month word → month number.
// July forms (cervenec/cervenci/cervence) come before June forms (cerven/cervna/cervnu)
// to prevent substring collision: "cervenec" contains "cerven", so July must win.
const MONTH_WORD_MAP: Record<string, number> = {
  leden: 1, lednu: 1, ledna: 1,
  unor: 2, unoru: 2, unora: 2,
  brezen: 3, breznu: 3, brezna: 3,
  duben: 4, dubnu: 4, dubna: 4,
  kveten: 5, kvetnu: 5, kvetna: 5,
  cervenec: 7, cervenci: 7, cervence: 7,   // July — MUST be before June entries
  cerven: 6, cervnu: 6, cervna: 6,
  srpen: 8, srpnu: 8, srpna: 8,
  zari: 9,
  rijen: 10, rijnu: 10, rijna: 10,
  listopad: 11, listopadu: 11,
  prosinec: 12, prosinci: 12, prosince: 12,
};

// Czech month names in genitive form for user-facing labels
const MONTH_LABELS_GENITIVE = [
  "ledna", "února", "března", "dubna", "května", "června",
  "července", "srpna", "září", "října", "listopadu", "prosince",
];

// Search for month names in normalized text, checking July forms before June
// to avoid false positives ("cervenec" contains "cerven").
function inferMonth(text: string): number | undefined {
  const ordered: Array<[number, string[]]> = [
    [7, ["cervenec", "cervenci", "cervence"]],   // July before June!
    [6, ["cerven", "cervnu", "cervna"]],
    [1, ["leden", "lednu", "ledna"]],
    [2, ["unor", "unoru", "unora"]],
    [3, ["brezen", "breznu", "brezna"]],
    [4, ["duben", "dubnu", "dubna"]],
    [5, ["kveten", "kvetnu", "kvetna"]],
    [8, ["srpen", "srpnu", "srpna"]],
    [9, ["zari"]],
    [10, ["rijen", "rijnu", "rijna"]],
    [11, ["listopad", "listopadu"]],
    [12, ["prosinec", "prosinci", "prosince"]],
  ];
  return ordered.find(([, names]) => names.some((name) => text.includes(name)))?.[0];
}

function getMonthRange(month: number, today = new Date()) {
  const currentMonth = today.getMonth() + 1;
  const year = month >= currentMonth ? today.getFullYear() : today.getFullYear() + 1;
  const dateFrom = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const dateTo = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { dateFrom, dateTo };
}

function fmt(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function lastDayOf(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

// Returns the year to use for a date window starting on (month, day).
// Uses current year if that date is today or later, otherwise next year.
function yearFor(month: number, day: number, today: Date): number {
  const year = today.getFullYear();
  return new Date(year, month - 1, day) >= today ? year : year + 1;
}

type DateWindow = {
  targetMonth?: number;
  dateFrom: string;
  dateTo: string;
  datePrecision: DatePrecision;
  dateLabel: string;
};

/**
 * Parses Czech natural language date phrases from normalized text and returns
 * a structured date window. Returns undefined when no phrase is detected so
 * the caller can fall back to plain month detection.
 *
 * Handles:
 *   - month transitions  "přelom [m1] a/[/] [m2]"
 *   - early month        "začátkem/začátku/první část [m]"
 *   - mid month          "v půlce/v polovině/kolem poloviny [m]"
 *   - late month         "na konci/koncem/poslední část [m]"
 *   - week               "[první|druhý|třetí|čtvrtý|poslední] týden v [m]"
 */
export function inferDateWindow(normalizedText: string, today = new Date()): DateWindow | undefined {
  const w = (word: string) => MONTH_WORD_MAP[word];

  // 1. Month transition: "přelom [m1] a [m2]" / "přelom [m1]/[m2]"
  const transMatch = normalizedText.match(
    /prelom(?:u)?\s+([a-z]+)(?:\s+a\s+|\s*\/\s*|\s+)([a-z]+)/,
  );
  if (transMatch) {
    const m1 = w(transMatch[1]);
    const m2 = w(transMatch[2]);
    if (m1 && m2 && m1 !== m2) {
      // Year is determined by when the transition ends (7th of m2)
      const m2Year = yearFor(m2, 7, today);
      const m1Year = m1 < m2 ? m2Year : m2Year - 1; // handles Dec→Jan
      const lastDayM1 = lastDayOf(m1Year, m1);
      return {
        dateFrom: fmt(m1Year, m1, lastDayM1 - 6),
        dateTo: fmt(m2Year, m2, 7),
        datePrecision: "month-transition",
        dateLabel: `přelom ${MONTH_LABELS_GENITIVE[m1 - 1]} a ${MONTH_LABELS_GENITIVE[m2 - 1]} ${m1Year}`,
      };
    }
  }

  // 2. Early month: "začátkem [m]", "na začátku [m]", "první část [m]"
  const earlyMatch =
    normalizedText.match(/(?:na\s+)?zacatk(?:u|em)\s+([a-z]+)/) ??
    normalizedText.match(/prvni\s+cast\s+([a-z]+)/);
  if (earlyMatch) {
    const m = w(earlyMatch[1]);
    if (m) {
      const year = yearFor(m, 1, today);
      return {
        targetMonth: m,
        dateFrom: fmt(year, m, 1),
        dateTo: fmt(year, m, 10),
        datePrecision: "early-month",
        dateLabel: `začátek ${MONTH_LABELS_GENITIVE[m - 1]} ${year}`,
      };
    }
  }

  // 3. Mid month: "v půlce [m]", "v polovině [m]", "kolem poloviny [m]"
  const midMatch =
    normalizedText.match(/(?:v\s+)?pulce\s+([a-z]+)/) ??
    normalizedText.match(/(?:v\s+)?polovin[ey]\s+([a-z]+)/) ??
    normalizedText.match(/kolem\s+poloviny\s+([a-z]+)/);
  if (midMatch) {
    const m = w(midMatch[1]);
    if (m) {
      const year = yearFor(m, 11, today);
      return {
        targetMonth: m,
        dateFrom: fmt(year, m, 11),
        dateTo: fmt(year, m, 20),
        datePrecision: "mid-month",
        dateLabel: `polovina ${MONTH_LABELS_GENITIVE[m - 1]} ${year}`,
      };
    }
  }

  // 4. Late month: "na konci [m]", "koncem [m]", "poslední část [m]"
  const lateMatch =
    normalizedText.match(/(?:na\s+)?konc(?:i|em)\s+([a-z]+)/) ??
    normalizedText.match(/posledni\s+cast\s+([a-z]+)/);
  if (lateMatch) {
    const m = w(lateMatch[1]);
    if (m) {
      const year = yearFor(m, 21, today);
      const lastDay = lastDayOf(year, m);
      return {
        targetMonth: m,
        dateFrom: fmt(year, m, 21),
        dateTo: fmt(year, m, lastDay),
        datePrecision: "late-month",
        dateLabel: `konec ${MONTH_LABELS_GENITIVE[m - 1]} ${year}`,
      };
    }
  }

  // 5. Week: "[ordinal] týden v [m]"
  const weekMatch = normalizedText.match(
    /(prvni|druhy|treti|ctvrty|posledni)\s+tyden\s+(?:v\s+)?([a-z]+)/,
  );
  if (weekMatch) {
    const ordinal = weekMatch[1];
    const m = w(weekMatch[2]);
    if (m) {
      const weekStartDays: Record<string, number> = { prvni: 1, druhy: 8, treti: 15, ctvrty: 22 };
      const weekLabels: Record<string, string> = {
        prvni: "první", druhy: "druhý", treti: "třetí", ctvrty: "čtvrtý", posledni: "poslední",
      };

      if (ordinal === "posledni") {
        // Approximate start day using current year to select the correct year,
        // then recompute with the actual year's month length.
        const approxStart = lastDayOf(today.getFullYear(), m) - 6;
        const year = yearFor(m, approxStart, today);
        const lastDay = lastDayOf(year, m);
        return {
          targetMonth: m,
          dateFrom: fmt(year, m, lastDay - 6),
          dateTo: fmt(year, m, lastDay),
          datePrecision: "week",
          dateLabel: `poslední týden ${MONTH_LABELS_GENITIVE[m - 1]} ${year}`,
        };
      }

      const startDay = weekStartDays[ordinal];
      const year = yearFor(m, startDay, today);
      return {
        targetMonth: m,
        dateFrom: fmt(year, m, startDay),
        dateTo: fmt(year, m, startDay + 6),
        datePrecision: "week",
        dateLabel: `${weekLabels[ordinal]} týden ${MONTH_LABELS_GENITIVE[m - 1]} ${year}`,
      };
    }
  }

  return undefined;
}

function inferDestinationMode(text: string): DestinationMode | undefined {
  if (/\b(k mori|more|plaz)\b/.test(text)) return "sea";
  if (/\b(za teplem|teplo)\b/.test(text)) return "warm";
  if (/\b(city break|mesto|eurovikend)\b/.test(text)) return "cityBreak";
  return undefined;
}

/**
 * Infers a minimum temperature preference from normalized (no-diacritics) text.
 * Matches patterns like:
 *   - "aspon X" / "aspon X stupnu" / "aspon X °c"
 *   - "alespon X" / "alespon X stupnu"
 *   - "minimalne X" / "minimalne X °c"
 *   - "min X"
 *   - "nad X stupni" / "nad X°c"
 */
function inferTemperature(text: string): number | undefined {
  const parsed = parseMinTemperature(text);
  if (parsed !== undefined) return parsed;
  const patterns = [
    // "nad X stupni" / "nad X°c" — "nad" before number without requiring word boundary after number
    /\bnad\s+(\d{1,2})\s*(?:stupni|stupnu|stupne|°c|c)\b/,
    // "aspon/alespon/minimalne/min X [unit]"
    /\b(?:alespon|aspon|minimalne|min)\s+(\d{1,2})\s*(?:stupnu|stupne|stupni|°c|c)?\b/,
    // bare "nad X" without explicit unit (only match if followed by word boundary or end)
    /\bnad\s+(\d{1,2})\b/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/**
 * Infers a general weather preference from normalized (no-diacritics) text.
 * Returns the first matched preference string or undefined.
 *
 * Recognized preferences:
 *   "no-rain"  — "bez deste" / "bez deste"
 *   "warm"     — "kde bude teplo" / "za teplem" / "v teple"
 *   "sunny"    — "slunecno"
 */
function inferWeatherPreference(text: string): string | undefined {
  if (/\bbez\s+deste\b/.test(text)) return "no-rain";
  if (/\b(kde\s+bude\s+teplo|za\s+teplem|v\s+teple)\b/.test(text)) return "warm";
  if (/\bslunecno\b/.test(text)) return "sunny";
  return undefined;
}

export function parseTravelWish(wish: string, base: Partial<TravelSearchRequest> = {}): TravelSearchRequest {
  const text = normalizeText(wish);
  const adults = parseAdults(text);
  // Only travellers named in the wish make a stated amount a party total — never a preference default.
  const budget = parseBudget(text, adults);
  const exactDates = parseExactDates(text, new Date());
  // "Za 14 dní" says when to leave, never how long to stay.
  const tripLength = parseTripLength(withoutRelativeDeparture(text));
  const relative = parseRelativeDeparture(text, new Date());
  const origins = inferOrigins(text);
  const destinationMode = inferDestinationMode(text);
  const minTemperatureC = inferTemperature(text);
  const weatherPreference = inferWeatherPreference(text);

  const parsed: TravelSearchRequest = {
    ...defaultSearchRequest,
    ...base,
    wish,
    assumptions: [...(base.assumptions ?? defaultSearchRequest.assumptions ?? [])],
    unsupportedConstraints: [...(base.unsupportedConstraints ?? [])],
  };

  if (destinationMode) parsed.destinationMode = destinationMode;
  if (text.includes("vikend")) parsed.weekendOnly = true;
  if (adults !== undefined) parsed.adults = adults;
  const maxStops = parseMaxStops(text);
  if (wantsDirectOnly(text)) parsed.directOnly = true;
  else if (maxStops !== undefined) {
    // An explicit "max 1 přestup" wins over a "direct only" default from preferences.
    parsed.maxStops = maxStops;
    if (maxStops > 0) parsed.directOnly = false;
  }
  if (wantsCheapest(text)) parsed.intent = "cheapest";
  if (text.includes("komfort") || text.includes("pohodl")) parsed.intent = "comfort";
  if (text.includes("cena/vykon") || text.includes("cena vykon")) parsed.intent = "value";
  if (text.includes("nechci odlet pred 6") || text.includes("ne pred 6") || text.includes("bez ranniho odletu") || wantsNoEarlyFlights(text)) {
    parsed.avoidEarlyFlights = true;
  }

  if (budget) {
    // Prices are per person: a party total ("pro dva do 20 000") is split per traveller.
    const travellers = parsed.adults ?? 1;
    parsed.maxBudget = budget.party ? Math.round(budget.amount / travellers) : budget.amount;
    parsed.budgetPartyTotal = budget.party ? budget.amount : undefined;
    parsed.budgetType = budget.kind;
    if (budget.kind === "flight") {
      parsed.assumptions = [...(parsed.assumptions ?? []), "Rozpočet bereme jako cenu letenky na osobu. Celkový odhad výletu může být vyšší."];
    } else if (budget.party) {
      parsed.assumptions = [...(parsed.assumptions ?? []), `Celkový rozpočet ${budget.amount.toLocaleString("cs-CZ")} Kč pro ${travellers} osoby bereme jako ${parsed.maxBudget.toLocaleString("cs-CZ")} Kč na osobu (letenka + ubytování + doprava).`];
    } else {
      parsed.assumptions = [...(parsed.assumptions ?? []), `Celkový rozpočet výletu: do ${parsed.maxBudget.toLocaleString("cs-CZ")} Kč na osobu (letenka + ubytování + doprava).`];
    }
  }
  if (origins.length > 0) parsed.origins = origins;

  // Apply explicit temperature first; fall back to warm-weather baseline when
  // the user expressed a warm-destination preference but gave no explicit threshold.
  if (minTemperatureC !== undefined) {
    parsed.minTemperatureC = minTemperatureC;
  } else if (weatherPreference === "warm" || /\b(kde\s+bude\s+teplo|za\s+teplem)\b/.test(text)) {
    parsed.minTemperatureC = 18;
  }

  // Dates: exact trip dates, then phrase-level windows, then a plain month, then a season.
  const dateWindow = exactDates || relative ? undefined : inferDateWindow(text);
  if (exactDates) {
    parsed.dateFrom = exactDates.depart;
    parsed.dateTo = exactDates.return;
    parsed.datePrecision = "exact";
    parsed.dateLabel = exactDates.label;
    parsed.targetMonth = undefined;
  } else if (relative) {
    parsed.dateFrom = relative.dateFrom;
    parsed.dateTo = relative.dateTo;
    parsed.datePrecision = "relative";
    parsed.dateLabel = relative.label;
    parsed.targetMonth = undefined;
  } else if (dateWindow) {
    parsed.dateFrom = dateWindow.dateFrom;
    parsed.dateTo = dateWindow.dateTo;
    parsed.datePrecision = dateWindow.datePrecision;
    parsed.dateLabel = dateWindow.dateLabel;
    if (dateWindow.targetMonth !== undefined) parsed.targetMonth = dateWindow.targetMonth;
  } else {
    const targetMonth = inferMonth(text);
    if (targetMonth) {
      const range = getMonthRange(targetMonth);
      parsed.targetMonth = targetMonth;
      parsed.dateFrom = range.dateFrom;
      parsed.dateTo = range.dateTo;
      parsed.datePrecision = "month";
    } else {
      const season = parseSeason(text, new Date());
      if (season) {
        parsed.dateFrom = season.dateFrom;
        parsed.dateTo = season.dateTo;
        parsed.datePrecision = "season";
        parsed.dateLabel = season.label;
      }
    }
  }

  const destination = parseDestinations(wish);
  if (destination.codes.length > 0) {
    parsed.destinationCodes = destination.codes;
  } else if (destination.areaId) {
    parsed.destinationAreaId = destination.areaId;
    parsed.destinationAreaLabel = destination.areaLabel;
  } else if (destination.scope) {
    parsed.exploreScope = destination.scope;
  } else if (wantsWorldwide(text)) {
    parsed.exploreScope = "world";
  }

  // Weekdays, departure / arrival times, night arrivals (strict when stated, soft when inferred).
  const schedule = parseSchedule(text);
  const { recognized, ...scheduleFields } = schedule;
  Object.assign(parsed, scheduleFields);
  if (schedule.softConstraints?.includes("departAfter")) parsed.assumptions = [...(parsed.assumptions ?? []), `„Po práci“ bereme jako odlet od ${schedule.departAfter} — jen jako přání, ne podmínku.`];

  // Recognized wishes the engine cannot apply yet are reported, never silently dropped.
  const handled = new Set<string>([
    ...(recognized.includes("departWeekdays") || recognized.includes("returnWeekdays") ? ["weekday"] : []),
    ...(recognized.includes("departAfter") ? ["departAfter"] : []),
    ...(recognized.includes("returnBy") || schedule.returnWeekdayLatest ? ["returnBy"] : []),
  ]);
  const unsupported = detectUnsupported(text).filter((key) => !handled.has(key)).map((key) => UNSUPPORTED_LABELS[key]);
  if (unsupported.length > 0) parsed.unsupportedConstraints = [...new Set([...(parsed.unsupportedConstraints ?? []), ...unsupported])];

  // The default flight budget (7 000 Kč) is a European default: applied to a
  // long-haul wish it would hide every real offer. Only an explicit budget counts there.
  if (!budget && base.maxBudget === undefined && isLongHaulRequest(parsed)) {
    parsed.maxBudget = undefined;
    parsed.budgetType = undefined;
    parsed.assumptions = [...(parsed.assumptions ?? []), "Dálková cesta: výchozí limit ceny letenky nepoužíváme — zadej rozpočet, pokud ho chceš omezit."];
  }

  // Trip length: exact dates or the wish win; otherwise caller-provided nights count as an
  // explicit requirement; otherwise the intent-based duration policy decides.
  if (exactDates) {
    parsed.minNights = exactDates.nights;
    parsed.maxNights = exactDates.nights;
    return withDurationPolicy(parsed, { length: { kind: "explicit", minNights: exactDates.nights, maxNights: exactDates.nights, label: exactDates.label }, explicit: true });
  }
  if (tripLength?.kind === "explicit") {
    parsed.minNights = tripLength.minNights;
    parsed.maxNights = tripLength.maxNights;
    return withDurationPolicy(parsed, { length: tripLength, explicit: true });
  }
  const callerNights = base.minNights !== undefined && base.maxNights !== undefined;
  return withDurationPolicy(parsed, { length: tripLength, explicit: callerNights && tripLength === undefined });
}
