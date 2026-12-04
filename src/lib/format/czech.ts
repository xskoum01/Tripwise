/**
 * Czech presentation helpers shared by server and client components.
 * Pure functions only — no Intl time zone surprises: all dates are
 * YYYY-MM-DD strings interpreted as calendar dates.
 */

const ORIGIN_NAMES: Record<string, { nominative: string; genitive: string }> = {
  PRG: { nominative: "Praha", genitive: "Prahy" },
  VIE: { nominative: "Vídeň", genitive: "Vídně" },
  BRQ: { nominative: "Brno", genitive: "Brna" },
  PED: { nominative: "Pardubice", genitive: "Pardubic" },
  BTS: { nominative: "Bratislava", genitive: "Bratislavy" },
  OSR: { nominative: "Ostrava", genitive: "Ostravy" },
  KTW: { nominative: "Katovice", genitive: "Katovic" },
};

export function originName(code: string): string {
  return ORIGIN_NAMES[code]?.nominative ?? code;
}

export function originGenitive(code: string): string {
  return ORIGIN_NAMES[code]?.genitive ?? code;
}

export function formatCzk(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return `${Math.round(value).toLocaleString("cs-CZ")} Kč`;
}

export function nightsLabel(nights: number): string {
  if (nights === 1) return "1 noc";
  if (nights >= 2 && nights <= 4) return `${nights} noci`;
  return `${nights} nocí`;
}

export function pluralCz(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count >= 2 && count <= 4) return few;
  return many;
}

function parts(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}

/** "22.–26. 1." or "29. 5.–2. 6." (or with years when crossing a year). */
export function formatShortRange(depart: string, returnDate: string): string {
  const a = parts(depart);
  const b = parts(returnDate);
  if (a.y !== b.y) return `${a.d}. ${a.m}. ${a.y}–${b.d}. ${b.m}. ${b.y}`;
  if (a.m === b.m) return `${a.d}.–${b.d}. ${b.m}.`;
  return `${a.d}. ${a.m}.–${b.d}. ${b.m}.`;
}

const WEEKDAYS = ["ne", "po", "út", "st", "čt", "pá", "so"];
const MONTHS_GENITIVE = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
const MONTHS_NOMINATIVE = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];

export function weekdayShort(date: string): string {
  const { y, m, d } = parts(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** "čt 22. 1." */
export function formatDayShort(date: string): string {
  const { m, d } = parts(date);
  return `${weekdayShort(date)} ${d}. ${m}.`;
}

/** "22. 1. 2027" */
export function formatDateCz(date: string): string {
  const { y, m, d } = parts(date);
  return `${d}. ${m}. ${y}`;
}

/** "čt 22. 1. 2027" */
export function formatDayWithYear(date: string): string {
  const { y, m, d } = parts(date);
  return `${weekdayShort(date)} ${d}. ${m}. ${y}`;
}

/** "čt 22. – po 26. ledna 2027" */
export function formatLongRange(depart: string, returnDate: string): string {
  const a = parts(depart);
  const b = parts(returnDate);
  const left = a.m === b.m && a.y === b.y ? `${weekdayShort(depart)} ${a.d}.` : `${weekdayShort(depart)} ${a.d}. ${MONTHS_GENITIVE[a.m - 1]}${a.y !== b.y ? ` ${a.y}` : ""}`;
  return `${left} – ${weekdayShort(returnDate)} ${b.d}. ${MONTHS_GENITIVE[b.m - 1]} ${b.y}`;
}

/** "leden 2027" */
export function monthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const name = MONTHS_NOMINATIVE[m - 1];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

/** Genitive month name for phrases like "koncem ledna". */
export function monthGenitive(date: string): string {
  return MONTHS_GENITIVE[parts(date).m - 1];
}

/** "před 3 min", "před 2 h", "včera", "před 4 dny" */
export function formatRelative(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return "nikdy";
  const diffMs = now.getTime() - new Date(iso).getTime();
  const minutes = Math.max(0, Math.round(diffMs / 60000));
  if (minutes < 1) return "právě teď";
  if (minutes < 60) return `před ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `před ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return "včera";
  return `před ${days} ${pluralCz(days, "dnem", "dny", "dny")}`;
}

/** "3 h 50 min" */
export function formatDuration(minutes: number | undefined): string | undefined {
  if (minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) return undefined;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "06:15" from an ISO-like local date time ("2027-01-22T06:15:00"). */
export function timeOf(dateTime: string | undefined): string | undefined {
  if (!dateTime || dateTime.length < 16) return undefined;
  return dateTime.slice(11, 16);
}

export function dateOf(dateTime: string | undefined): string | undefined {
  if (!dateTime || dateTime.length < 10) return undefined;
  return dateTime.slice(0, 10);
}

/** "z" / "ze" before a number in genitive: ze 2, ze 3, ze 4, ze 7 letišť; z 5, z 8. */
export function fromWithNumber(n: number): string {
  return [2, 3, 4, 6, 7].includes(n) ? "ze" : "z";
}

/**
 * Airline names from Google come joined in English ("Ryanair and Vueling",
 * "Transavia, KLM, and Vueling") — the app is Czech, so join them with "+".
 */
export function czechAirlineNames(value: string): string {
  return value.replace(/,?\s+and\s+/g, " + ").replace(/,\s+/g, " + ");
}
