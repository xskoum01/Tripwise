/**
 * Czech trip-length semantics (pure, client-safe).
 *
 *  - "N nocí"        → N nights
 *  - "N dní / dnů"   → N − 1 nights (a 3-day trip has 2 nights); from 7 days N − 1 to N
 *                      ("na 14 dní" is used for 13 and 14 nights)
 *  - "za 14 dní", "během dvou týdnů" are departure times, not lengths (relativeDates.ts)
 *  - word numerals   → "na dvě noci", "na pět dní"
 *  - "týden"         → about 7 nights (6–8); "dva týdny" → 13–15
 *  - "víkend"        → a weekend (handled by the duration policy: 2–3 nights,
 *                      3–4 for a beach weekend; never longer than 4)
 *  - "prodloužený víkend" → 3–4 nights
 *
 * Date phrases such as "první týden v červnu" or "příští týden" are *not*
 * trip lengths and are ignored here.
 */

export type ParsedTripLength =
  | { kind: "explicit"; minNights: number; maxNights: number; label: string }
  | { kind: "weekend"; extended: boolean; label: string };

const NUMBER_WORDS: Record<string, number> = {
  jedna: 1, jednu: 1, jeden: 1, jedne: 1, jednoho: 1,
  dve: 2, dva: 2, dvou: 2,
  tri: 3, trech: 3,
  ctyri: 4, ctyrech: 4,
  pet: 5, sest: 6, sedm: 7, osm: 8, devet: 9, deset: 10,
  jedenact: 11, dvanact: 12, trinact: 13, ctrnact: 14,
};

const NUMBER = `(\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`;
const NIGHT_UNIT = "(?:noc|noci|noce)";
const DAY_UNIT = "(?:den|dne|dni|dny|dnu)";

function toNumber(token: string): number | undefined {
  if (/^\d+$/.test(token)) return Number(token);
  return NUMBER_WORDS[token];
}

function nightsLabel(min: number, max: number): string {
  const unit = (n: number) => (n === 1 ? "noc" : n >= 2 && n <= 4 ? "noci" : "nocí");
  return min === max ? `${min} ${unit(min)}` : `${min}–${max} ${unit(max)}`;
}

function clampNights(n: number): number {
  return Math.min(30, Math.max(1, n));
}

/** Expects normalized text (lower case, no diacritics). */
export function parseTripLength(text: string): ParsedTripLength | undefined {
  // Ranges first: "3-5 nocí", "4 až 6 dní", "tři až pět nocí".
  const range = text.match(new RegExp(`\\b${NUMBER}\\s*(?:-|–|az)\\s*${NUMBER}\\s*(${NIGHT_UNIT}|${DAY_UNIT})\\b`));
  if (range) {
    const a = toNumber(range[1]);
    const b = toNumber(range[2]);
    if (a !== undefined && b !== undefined) {
      const days = new RegExp(`^${DAY_UNIT}$`).test(range[3]);
      const min = clampNights(Math.min(a, b) - (days ? 1 : 0));
      const max = clampNights(Math.max(a, b) - (days ? 1 : 0));
      return { kind: "explicit", minNights: min, maxNights: max, label: nightsLabel(min, max) };
    }
  }

  const nights = text.match(new RegExp(`\\b${NUMBER}\\s*${NIGHT_UNIT}\\b`));
  if (nights) {
    const n = toNumber(nights[1]);
    if (n !== undefined) return { kind: "explicit", minNights: clampNights(n), maxNights: clampNights(n), label: nightsLabel(clampNights(n), clampNights(n)) };
  }

  const days = text.match(new RegExp(`\\b${NUMBER}\\s*${DAY_UNIT}\\b`));
  if (days) {
    const n = toNumber(days[1]);
    if (n !== undefined) {
      // "Na 3 dny" = 2 nights. A holiday "na 14 dní" is said of both 13 and 14 nights
      // (tour operators: "14 dní / 13 nocí"; colloquially two weeks): both count.
      const min = clampNights(n - 1);
      const max = n >= 7 ? clampNights(n) : min;
      return { kind: "explicit", minNights: min, maxNights: max, label: nightsLabel(min, max) };
    }
  }

  // "dva týdny", "2 týdny", "14denní" handled above via days; weeks here.
  const weeks = text.match(new RegExp(`\\b${NUMBER}\\s*tydn(?:y|u)\\b`));
  if (weeks) {
    const n = toNumber(weeks[1]);
    if (n !== undefined && n >= 2 && n <= 4) {
      const centre = n * 7;
      return { kind: "explicit", minNights: centre - 1, maxNights: centre + 1, label: `${n} týdny` };
    }
  }

  // "na týden", "týden u moře", "týdenní dovolená" — but not date phrases
  // ("první týden v červnu", "příští týden", "tento týden").
  const week = /(?<!(?:prvni|druhy|treti|ctvrty|posledni|pristi|tento|tenhle|minuly|tomto|pristim)\s)\btyden(?:ni|ni\w*)?\b/.test(text);
  if (week) return { kind: "explicit", minNights: 6, maxNights: 8, label: "asi týden (6–8 nocí)" };

  if (/\b(?:prodlouzen\w*|dlouh\w*)\s+vikend\w*\b/.test(text)) return { kind: "weekend", extended: true, label: "prodloužený víkend" };
  if (/\bvikend\w*\b/.test(text)) return { kind: "weekend", extended: false, label: "víkend" };

  return undefined;
}
