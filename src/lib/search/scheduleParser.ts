import type { ScheduleConstraints, ScheduleKey } from "./schedule";

/**
 * Czech weekday and time-of-day wishes → schedule constraints (pure; expects
 * normalized text: lower case, no diacritics).
 *
 *   "odlet v pátek", "ve čtvrtek nebo v pátek odlet"      → departure weekdays (strict)
 *   "návrat v neděli", "zpět v neděli"                     → return weekday (strict)
 *   "nejpozději zpět v neděli"                             → back by the first Sunday (strict)
 *   "od pátku do neděle", "pátek–neděle", "z pátku na neděli" → both
 *   "odlet po 16:00", "odlet od 17 h"                      → departure time (strict)
 *   "po práci"                                             → departure from 16:00 (soft, inferred)
 *   "odlet odpoledne" / "odlet večer"                      → from 12:00 / 17:00 (soft)
 *   "zpět do 20:00", "přílet domů do 21 h"                 → arrival home by (strict)
 *   "… v neděli večer" (return)                            → still home that day (strict)
 *   "nechci přiletět v noci", "bez nočního příletu"        → no 23–6 h landing (strict)
 */

const DAYS: Array<[number, RegExp]> = [
  [1, /^pondel/],
  [2, /^uter/],
  [3, /^stred/],
  [4, /^ctvrt/],
  [5, /^pat(?:ek|ku)$/],
  [6, /^sobot/],
  [0, /^nedel/],
];
const WD = String.raw`(pondel\w*|uter\w*|stred\w*|ctvrt\w*|pat(?:ek|ku)|sobot\w*|nedel\w*)`;
const WD_ANY = String.raw`(?:pondel\w*|uter\w*|stred\w*|ctvrt\w*|pat(?:ek|ku)|sobot\w*|nedel\w*)`;
const DEPART = String.raw`(?:odlet\w*|odlit\w*|odletat|odletame|vyraz\w*|letet|letime|odjezd\w*)`;
const RETURN = String.raw`(?:navrat\w*|zpet|zpatky|domu|prilet\w*\s+domu|vratit\w*|vracet)`;

function day(word: string): number | undefined {
  return DAYS.find(([, re]) => re.test(word))?.[0];
}

function daysIn(fragment: string): number[] {
  const out: number[] = [];
  for (const m of fragment.matchAll(new RegExp(WD, "g"))) {
    const d = day(m[1]);
    if (d !== undefined && !out.includes(d)) out.push(d);
  }
  return out;
}

function hhmm(h: string, m?: string): string | undefined {
  const hour = Number(h);
  const minute = m ? Number(m) : 0;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export type ParsedSchedule = ScheduleConstraints & { recognized: ScheduleKey[] };

export function parseSchedule(text: string): ParsedSchedule {
  const out: ParsedSchedule = { recognized: [] };
  const soft: ScheduleKey[] = [];

  // Ranges: "od pátku do neděle", "z pátku na neděli", "pátek–neděle", "pátek až neděle".
  const range =
    text.match(new RegExp(String.raw`\b(?:od|z|ze)\s+${WD}\s+(?:do|na)\s+${WD}`)) ??
    text.match(new RegExp(String.raw`\b${WD}\s*(?:-|–|az)\s*${WD}`));
  if (range) {
    const a = day(range[1]);
    const b = day(range[2]);
    if (a !== undefined && b !== undefined && a !== b) {
      out.departWeekdays = [a];
      out.returnWeekdays = [b];
    }
  }

  // Departure weekdays: "odlet v pátek", "odlet ve čtvrtek nebo v pátek", "v pátek odlet".
  if (!out.departWeekdays) {
    const after = text.match(new RegExp(String.raw`\b${DEPART}\s+(?:nejlepe\s+|idealne\s+)?((?:(?:v|ve)\s+${WD_ANY}(?:\s+(?:nebo|ci|a)\s+)?)+)`));
    const before = text.match(new RegExp(String.raw`\b((?:(?:v|ve)\s+${WD_ANY}(?:\s+(?:nebo|ci)\s+)?)+)\s+(?:rano\s+|vecer\s+|odpoledne\s+)?${DEPART}`));
    const days = daysIn((after?.[1] ?? before?.[1] ?? "").trim());
    if (days.length > 0) out.departWeekdays = days;
  }

  // Return weekday: "návrat v neděli", "zpět nejpozději v neděli", "nejpozději zpět v neděli".
  const returnMatch =
    text.match(new RegExp(String.raw`\b(nejpozdeji\s+)?${RETURN}\s+(nejpozdeji\s+)?(?:v|ve)\s+${WD}(\s+vecer)?`)) ??
    text.match(new RegExp(String.raw`\b(nejpozdeji\s+)?(?:v|ve)\s+${WD}\s+(vecer\s+)?${RETURN}`));
  if (returnMatch) {
    const groups = returnMatch.slice(1).filter((g): g is string => g !== undefined);
    const wd = groups.map((g) => day(g.trim())).find((d) => d !== undefined);
    if (wd !== undefined && !out.returnWeekdays) {
      out.returnWeekdays = [wd];
      if (/nejpozdeji/.test(returnMatch[0])) out.returnWeekdayLatest = true;
    }
    if (/vecer/.test(returnMatch[0])) out.returnBy = "23:59";
  }

  // Departure time.
  const after = text.match(new RegExp(String.raw`\b${DEPART}\s+(?:(?:v|ve)\s+${WD_ANY}\s+)?(?:az\s+)?(?:po|od)\s+(\d{1,2})(?::(\d{2}))?\s*(?:h\b|hod\w*)?`));
  if (after) {
    const t = hhmm(after[1], after[2]);
    if (t) out.departAfter = t;
  } else if (/\bpo\s+praci\b/.test(text)) {
    out.departAfter = "16:00";
    soft.push("departAfter");
  } else if (new RegExp(String.raw`\b${DEPART}\s+(?:(?:v|ve)\s+${WD_ANY}\s+)?odpoledne\b|\bodpoledn\w*\s+${DEPART}`).test(text)) {
    out.departAfter = "12:00";
    soft.push("departAfter");
  } else if (new RegExp(String.raw`\b${DEPART}\s+(?:(?:v|ve)\s+${WD_ANY}\s+)?vecer\b|\bvecern\w*\s+${DEPART}`).test(text)) {
    out.departAfter = "17:00";
    soft.push("departAfter");
  }

  // Arrival home by a time: "zpět do 20:00", "přílet domů do 21 h", "doma do 22 hodin".
  const by = text.match(new RegExp(String.raw`\b(?:${RETURN}|doma)\s+(?:nejpozdeji\s+)?(?:(?:v|ve)\s+${WD_ANY}\s+)?do\s+(\d{1,2})(?::(\d{2}))?\s*(?:h\b|hod\w*)`)) ?? text.match(new RegExp(String.raw`\b(?:${RETURN}|doma)\s+(?:nejpozdeji\s+)?(?:(?:v|ve)\s+${WD_ANY}\s+)?do\s+(\d{1,2}):(\d{2})`));
  if (by) {
    const t = hhmm(by[1], by[2]);
    if (t) out.returnBy = t;
  }

  if (/\b(?:nechci|nechceme|ne)\s+(?:pri)?let(?:et|at)?\s+v\s+noci\b|\bbez\s+nocni(?:ho)?\s+prilet\w*|\bzadn\w*\s+nocni\w*\s+prilet\w*|\bne\s*nocni\s+prilet\w*|\bneprilet\w*\s+v\s+noci\b/.test(text)) out.noNightArrival = true;

  if (out.departWeekdays) out.recognized.push("departWeekdays");
  if (out.returnWeekdays) out.recognized.push("returnWeekdays");
  if (out.departAfter) out.recognized.push("departAfter");
  if (out.returnBy) out.recognized.push("returnBy");
  if (out.noNightArrival) out.recognized.push("noNightArrival");
  if (soft.length > 0) out.softConstraints = soft;
  return out;
}
