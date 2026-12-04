/**
 * Czech wish constraints that are easy to misread (pure, client-safe; all
 * functions expect normalized text: lower case, no diacritics).
 *
 *  - budget: only an amount that is clearly money — never a date ("do 20. června"),
 *    a number of connections ("max 1 přestup"), nights, days or degrees
 *  - travellers: "pro dva", "ve dvou", "pro 3 osoby"
 *  - exact trip dates: "od 10. do 20. června", "12.–15. března", "10. 6. – 20. 6."
 *  - seasons: "na jaře", "v létě", "na začátku léta"
 *  - comfort: direct flights, max connections, no early departures
 *  - recognized but unsupported wishes (weekday, time of day) are reported,
 *    never silently dropped
 */

export type BudgetKind = "flight" | "total";
export type ParsedBudget = { amount: number; kind: BudgetKind; /** The amount is for the whole party, not per person. */ party: boolean };

const MONTH_FORMS: Array<[number, string[]]> = [
  [7, ["cervenec", "cervenci", "cervence"]],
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

export function monthFromWord(word: string): number | undefined {
  return MONTH_FORMS.find(([, forms]) => forms.includes(word))?.[0];
}

const MONTH_WORD = MONTH_FORMS.flatMap(([, forms]) => forms)
  .sort((a, b) => b.length - a.length)
  .join("|");

// ── Budget ───────────────────────────────────────────────────────────────────

const MONEY_UNIT = /^\s*(?:kc|czk|korun\w*|,-|eur\b|€)/;
/** Units that make the number something other than money. */
const NON_MONEY_UNIT = /^\s*(?:\.|prestup\w*|noc\w*|noci|den\b|dne\b|dni\b|dnu\b|dny\b|tydn\w*|tyden|stupn\w*|°|c\b|h\b|hod\w*|osob\w*|lid\w*|dosp\w*|km\b|let\b|roku)/;

const TOTAL_SIGNALS = [
  /\bcel(?:y|eho|em|ou|a|e)\s+(?:vylet|dovolen|cest|pobyt)\w*/,
  /\bcelkem\b/,
  /\bcelkov\w*\b/,
  /\bse\s+vsim\b/,
  /\bvcetne\s+(?:ubytovani|vseho|vsech)\b/,
  /\bvsechno\s+(?:do|za)\b/,
  /\btrip\s+(?:do|za|celkem)\b/,
  /\bdovolen\w*\b/,
];
const FLIGHT_SIGNALS = [/\bletenk\w*/, /\blet\s+(?:do|za|max)\b/, /\bza\s+let\b/];

function budgetKind(text: string): BudgetKind {
  // A stated ticket wins: "letenka do 3000" stays a flight budget even on a holiday.
  if (FLIGHT_SIGNALS.some((p) => p.test(text))) return "flight";
  return TOTAL_SIGNALS.some((p) => p.test(text)) ? "total" : "flight";
}

/**
 * Money amount after "do / max / za / maximálně / nejvýš". A bare number is
 * money only when it is large enough to be a price (≥ 300) and not followed
 * by a date dot, a month or a non-money unit.
 */
export function parseBudget(text: string, adults: number | undefined): ParsedBudget | undefined {
  const pattern = /\b(?:do|max|maximalne|nejvys|za|budget|rozpocet)\s*(\d[\d\s.]*\d|\d)(?=(.{0,24}))/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[1];
    const after = text.slice((match.index ?? 0) + match[0].length);
    // "20. června", "20.6." — a date, not money.
    if (/^\d{1,2}\.$/.test(raw.trim()) || /^\d{1,2}\.\s*\d{1,2}\.?$/.test(raw.trim())) continue;
    if (new RegExp(`^\\.?\\s*(?:${MONTH_WORD})\\b`).test(after)) continue;
    const amount = Number(raw.replace(/[\s.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const money = MONEY_UNIT.test(after);
    if (!money && (NON_MONEY_UNIT.test(after) || amount < 300)) continue;
    const kind = budgetKind(text);
    const party = (adults ?? 1) > 1 && kind === "total" && !/\b(?:na\s+osobu|za\s+osobu|na\s+hlavu|kazdy)\b/.test(text);
    return { amount, kind, party };
  }
  return undefined;
}

// ── Travellers ───────────────────────────────────────────────────────────────

const PARTY_WORDS: Record<string, number> = { dva: 2, dve: 2, dvou: 2, tri: 3, trech: 3, ctyri: 4, ctyrech: 4, pet: 5, peti: 5, sest: 6 };

export function parseAdults(text: string): number | undefined {
  const word = text.match(/\b(?:pro|ve|v)\s+(dva|dve|dvou|tri|trech|ctyri|ctyrech|pet|peti|sest)(?:\s+(?:osob\w*|lid\w*|dospel\w*))?\b/);
  if (word) return PARTY_WORDS[word[1]];
  const digits = text.match(/\b(?:pro\s+)?([2-9])\s+(?:osob\w*|lid\w*|dospel\w*|cestujic\w*)\b/) ?? text.match(/\bpro\s+([2-9])\b(?!\s*(?:\.|noc|den|dni|dnu|tyd))/);
  if (digits) return Number(digits[1]);
  if (/\b(?:ve\s+dvou|pro\s+par|pro\s+pary|s\s+partner\w*|s\s+pritel\w*|s\s+manzel\w*)\b/.test(text)) return 2;
  return undefined;
}

// ── Exact trip dates and seasons ─────────────────────────────────────────────

export type ExactDates = { depart: string; return: string; nights: number; label: string };

const MONTH_LABELS_GENITIVE = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function validDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function nightsBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/**
 * Exact trip dates: departure on the first day, return on the second.
 * Recognized forms: "od 10. do 20. června", "10.–20. června", "12. – 15. 3.",
 * "od 28. června do 5. července", "10. 6. – 20. 6.". The year is the next
 * occurrence of the departure day.
 */
export function parseExactDates(text: string, today: Date): ExactDates | undefined {
  const sep = String.raw`\s*(?:-|–|—|az|do)\s*`;
  const day = String.raw`(\d{1,2})\.?`;
  const monthNum = String.raw`(\d{1,2})\.?`;
  const candidates: Array<() => { d1: number; m1: number; d2: number; m2: number } | undefined> = [
    // "od 28. června do 5. července", "28. června – 5. července"
    () => {
      const m = text.match(new RegExp(String.raw`(?:\bod\s+)?\b${day}\s*(${MONTH_WORD})\b${sep}${day}\s*(${MONTH_WORD})\b`));
      return m ? { d1: Number(m[1]), m1: monthFromWord(m[2])!, d2: Number(m[3]), m2: monthFromWord(m[4])! } : undefined;
    },
    // "od 10. do 20. června", "10.–20. června"
    () => {
      const m = text.match(new RegExp(String.raw`(?:\bod\s+)?\b(\d{1,2})\.${sep}${day}\s*(${MONTH_WORD})\b`));
      return m ? { d1: Number(m[1]), m1: monthFromWord(m[3])!, d2: Number(m[2]), m2: monthFromWord(m[3])! } : undefined;
    },
    // "10. 6. – 20. 6.", "12.3.-15.3."
    () => {
      const m = text.match(new RegExp(String.raw`(?:\bod\s+)?\b(\d{1,2})\.\s*(\d{1,2})\.(?:\s*\d{4})?${sep}${day}\s*${monthNum}`));
      return m ? { d1: Number(m[1]), m1: Number(m[2]), d2: Number(m[3]), m2: Number(m[4]) } : undefined;
    },
  ];
  for (const candidate of candidates) {
    const parts = candidate();
    if (!parts) continue;
    const { d1, m1, d2, m2 } = parts;
    const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    let year = today.getUTCFullYear();
    if (!validDay(year, m1, d1)) continue;
    if (Date.UTC(year, m1 - 1, d1) < startOfToday) year += 1;
    const returnYear = m2 < m1 ? year + 1 : year;
    if (!validDay(year, m1, d1) || !validDay(returnYear, m2, d2)) continue;
    const depart = iso(year, m1, d1);
    const ret = iso(returnYear, m2, d2);
    const nights = nightsBetween(depart, ret);
    if (nights < 1 || nights > 30) continue;
    const label = m1 === m2 ? `${d1}.–${d2}. ${MONTH_LABELS_GENITIVE[m2 - 1]} ${returnYear}` : `${d1}. ${MONTH_LABELS_GENITIVE[m1 - 1]} – ${d2}. ${MONTH_LABELS_GENITIVE[m2 - 1]} ${returnYear}`;
    return { depart, return: ret, nights, label };
  }
  return undefined;
}

export type SeasonWindow = { dateFrom: string; dateTo: string; label: string };

/** Meteorological seasons (month granularity); "začátek / konec" narrows to the first / last month. */
export function parseSeason(text: string, today: Date): SeasonWindow | undefined {
  const seasons: Array<{ re: RegExp; months: [number, number]; label: string; gen: string }> = [
    { re: /\b(?:na\s+jare|jaro|jarni\w*|jara)\b/, months: [3, 5], label: "jaro", gen: "jara" },
    { re: /\b(?:v\s+lete|leto|letni\w*|leta)\b/, months: [6, 8], label: "léto", gen: "léta" },
    { re: /\b(?:na\s+podzim|podzim\w*)\b/, months: [9, 11], label: "podzim", gen: "podzimu" },
    { re: /\b(?:v\s+zime|zima|zimni\w*|zimy)\b/, months: [12, 14], label: "zima", gen: "zimy" },
  ];
  for (const season of seasons) {
    if (!season.re.test(text)) continue;
    let [from, to] = season.months;
    let prefix = "";
    if (/\b(?:na\s+)?zacat(?:ku|kem|ek)\b/.test(text)) {
      to = from;
      prefix = "začátek ";
    } else if (/\b(?:na\s+)?konc(?:i|em)\b|\bkonec\b/.test(text)) {
      from = to;
      prefix = "konec ";
    }
    const month = (m: number) => ((m - 1) % 12) + 1;
    const yearOffset = (m: number) => Math.floor((m - 1) / 12);
    // The upcoming season — the current one while it has not ended yet.
    let year = today.getUTCFullYear();
    const endOf = (y: number) => Date.UTC(y + yearOffset(to), month(to), 0);
    if (endOf(year) < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) year += 1;
    const fromYear = year + yearOffset(from);
    const toYear = year + yearOffset(to);
    const lastDay = new Date(Date.UTC(toYear, month(to), 0)).getUTCDate();
    const dateFrom = iso(fromYear, month(from), 1);
    const startOfToday = today.toISOString().slice(0, 10);
    return {
      dateFrom: dateFrom < startOfToday ? startOfToday : dateFrom,
      dateTo: iso(toYear, month(to), lastDay),
      label: prefix ? `${prefix}${season.gen} ${toYear}` : `${season.label} ${toYear}`,
    };
  }
  return undefined;
}

// ── Comfort ──────────────────────────────────────────────────────────────────

export function wantsDirectOnly(text: string): boolean {
  return /\b(?:bez\s+prestup\w*|prim(?:y|e|ym|ymi|ou|a)\s+let\w*|primym\s+letem|jen\s+prim\w*|pouze\s+prim\w*|nonstop|non-stop|direct)\b/.test(text);
}

const STOP_WORDS: Record<string, number> = { jeden: 1, jednim: 1, jedna: 1, "1": 1, dva: 2, dve: 2, dvema: 2, "2": 2 };

/** "maximálně jeden přestup", "max 1 přestup", "nejvýš jedním přestupem", "s jedním přestupem nanejvýš". */
export function parseMaxStops(text: string): number | undefined {
  const m = text.match(/\b(?:max(?:imalne)?|nejvys(?:e)?|nanejvys|do|nejvic|maximum)\s*\.?\s*(?:se?\s+)?(jeden|jednim|jedna|dva|dve|dvema|1|2)\s+prestup\w*/);
  if (m) return STOP_WORDS[m[1]];
  if (/\bbez\s+(?:silen\w*|dlouh\w*|zbytecn\w*|vice)\s+prestup\w*/.test(text)) return 1;
  return undefined;
}

export function wantsNoEarlyFlights(text: string): boolean {
  return /\b(?:nechci\s+(?:odlet\w*\s+)?(?:brzy|brzo|rano)|ne\s+pred\s+\d|nechci\s+odlet\s+pred|bez\s+rann\w*|(?:brzy|brzo)\s+rano|zadn\w*\s+rann\w*|ne\s+(?:brzy\s+)?rano)/.test(text);
}

/** "přes 25 stupňů", "víc než 25 °C", "nad 25", "aspoň 25 stupňů". */
export function parseMinTemperature(text: string): number | undefined {
  const patterns = [
    /\b(?:nad|pres|vic\s+nez|vice\s+nez|od)\s+(\d{1,2})\s*(?:stupn\w*|°\s*c?|c)\b/,
    /\b(?:alespon|aspon|minimalne|min)\s+(\d{1,2})\s*(?:stupn\w*|°\s*c?|c)?\b/,
    /\b(?:nad|pres)\s+(\d{1,2})\b(?!\s*(?:\d|kc|czk|korun|noc|dn|tyd|prestup|osob|h\b|hod))/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (value >= 5 && value <= 40) return value;
    }
  }
  return undefined;
}

// ── Recognized but unsupported constraints ──────────────────────────────────

/** User-facing labels (also matched by the NL benchmark). Shown as "Tohle zatím neumíme zohlednit: …". */
export const UNSUPPORTED_LABELS = {
  weekday: "konkrétní dny odletu a návratu (např. pátek–neděle)",
  departAfter: "čas odletu (např. po práci)",
  returnBy: "nejpozdější čas návratu",
} as const;

export type UnsupportedKey = keyof typeof UNSUPPORTED_LABELS;

const WEEKDAY = String.raw`(?:pondel\w*|uter\w*|stred\w*|ctvrt(?:ek|ku)|pat(?:ek|ku)|sobot\w*|nedel\w*)`;

export function detectUnsupported(text: string): UnsupportedKey[] {
  const found: UnsupportedKey[] = [];
  if (new RegExp(String.raw`\b(?:v|ve|od|do|na)\s+${WEEKDAY}`).test(text) || new RegExp(String.raw`\b${WEEKDAY}\s*(?:-|–|az)\s*${WEEKDAY}`).test(text)) found.push("weekday");
  if (/\bpo\s+praci\b|\bodpoledn\w*\s+odlet|\bodlet\w*\s+(?:po|od)\s+\d{1,2}(?::\d{2})?\s*(?:h|hod)?\b|\bodlet\w*\s+(?:odpoledne|vecer)\b/.test(text)) found.push("departAfter");
  if (/\bnejpozdeji\b.*\b(?:zpet|navrat|doma)\b|\b(?:zpet|navrat|doma)\b.*\b(?:vecer|rano|nejpozdeji|do\s+\d{1,2}(?::\d{2})?\s*(?:h|hod))\b/.test(text)) found.push("returnBy");
  return found;
}

/** "kamkoliv na světě", "po celém světě" — the whole world rather than Europe. */
export function wantsWorldwide(text: string): boolean {
  return /\b(?:na\s+svete|po\s+(?:celem\s+)?svete|celem\s+svete|cely\s+svet|kamkoliv\s+do\s+sveta|do\s+sveta)\b/.test(text);
}

/** "co nejlevněji", "nejlevnější", "za co nejmíň". */
export function wantsCheapest(text: string): boolean {
  return /\b(?:nejlevnejsi\w*|nejlevneji|co\s+nejlevnej\w*|za\s+co\s+nejmin)\b/.test(text);
}
