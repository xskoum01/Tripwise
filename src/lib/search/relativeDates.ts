/**
 * Relative departure phrases (pure; normalized text). They say *when* to leave,
 * never how long to stay — "za 14 dní" is not a 13-night trip.
 *
 *   "za 14 dní", "za týden", "za dva týdny", "za měsíc"  → departure around today + N
 *   "během / v průběhu (následujících|příštích) dvou týdnů",
 *   "v příštích 14 dnech", "během 10 dní"                 → departure between tomorrow and today + N
 */

const NUMBER_WORDS: Record<string, number> = {
  jeden: 1, jednoho: 1, jednu: 1, dva: 2, dve: 2, dvou: 2, tri: 3, trech: 3, ctyri: 4, ctyr: 4, ctyrech: 4,
  pet: 5, peti: 5, sest: 6, sesti: 6, sedm: 7, sedmi: 7, osm: 8, osmi: 8, deset: 10, deseti: 10, ctrnact: 14, ctrnacti: 14,
};
const NUM = String.raw`(\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`;
const DAY = String.raw`(?:den|dne|dni|dnu|dny|dnech|dnu)`;
const WEEK = String.raw`(?:tyden|tydne|tydny|tydnu|tydnech)`;
const MONTH = String.raw`(?:mesic|mesice|mesicu|mesicich)`;
const UNIT = String.raw`(${DAY}|${WEEK}|${MONTH})`;
const NEXT = String.raw`(?:nasledujicich|pristich|dalsich|nejblizsich)`;

/** "za 14 dní" (in), "během … dvou týdnů" (within). */
const IN_RE = new RegExp(String.raw`\bza\s+(?:${NUM}\s+)?${UNIT}\b`);
const WITHIN_RE = new RegExp(String.raw`\b(?:behem|v\s+prubehu|v|do)\s+(?:${NEXT}\s+)?(?:${NUM}\s+)?${UNIT}\b`);

function toNumber(token: string | undefined): number {
  if (!token) return 1;
  return /^\d+$/.test(token) ? Number(token) : (NUMBER_WORDS[token] ?? 1);
}

function days(count: number, unit: string): number {
  if (new RegExp(`^${WEEK}$`).test(unit)) return count * 7;
  if (new RegExp(`^${MONTH}$`).test(unit)) return count * 30;
  return count;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function plus(today: Date, n: number): string {
  return iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + n)));
}

function short(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d}. ${m}.`;
}

export type RelativeWindow = { dateFrom: string; dateTo: string; label: string; kind: "in" | "within" };

export function parseRelativeDeparture(text: string, today: Date): RelativeWindow | undefined {
  const within = text.match(WITHIN_RE);
  // "v/do" alone only with "následujících/příštích" ("v 14 dnech" is unusual, "do 14 dnů" may be a deadline):
  if (within && (/^(?:behem|v\s+prubehu)/.test(within[0]) || new RegExp(NEXT).test(within[0]))) {
    const n = days(toNumber(within[1]), within[2]);
    if (n >= 2 && n <= 120) {
      const dateFrom = plus(today, 1);
      const dateTo = plus(today, n);
      return { dateFrom, dateTo, label: `odlet během ${n} dní (${short(dateFrom)}–${short(dateTo)})`, kind: "within" };
    }
  }
  const inMatch = text.match(IN_RE);
  if (inMatch) {
    const n = days(toNumber(inMatch[1]), inMatch[2]);
    if (n >= 2 && n <= 180) {
      const spread = n <= 14 ? 2 : n <= 31 ? 3 : 7;
      const dateFrom = plus(today, Math.max(1, n - spread));
      const dateTo = plus(today, n + spread);
      return { dateFrom, dateTo, label: `odlet zhruba za ${n} dní (${short(dateFrom)}–${short(dateTo)})`, kind: "in" };
    }
  }
  return undefined;
}

/** The text without relative departure phrases, so trip-length parsing never reads them as a stay. */
export function withoutRelativeDeparture(text: string): string {
  return text.replace(new RegExp(IN_RE.source, "g"), " ").replace(new RegExp(String.raw`\b(?:behem|v\s+prubehu)\s+(?:${NEXT}\s+)?(?:${NUM}\s+)?${UNIT}\b|\b(?:v|do)\s+${NEXT}\s+(?:${NUM}\s+)?${UNIT}\b`, "g"), " ");
}
