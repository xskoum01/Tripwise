import type { ParsedTripLength } from "./tripLength";

/**
 * Intent-aware trip-duration policy (pure, client-safe).
 *
 * Separates three things that used to be one pair of numbers:
 *  - the user's requirement (explicit length → wins, always),
 *  - the inferred preference (beach ≈ a week, city break ≈ 2–3 nights …),
 *  - provider query parameters (Explore's weekend/week buckets — never written
 *    back into the request).
 *
 * `acceptable` is the hard eligibility range used by the search filters;
 * `ideal` only affects ranking, recommendations, Calendar optimisation and the
 * choice of a representative catalogue date. Destination traits (Dubrovnik is
 * on the sea) are *not* intent — only the wish or an explicit filter is.
 */

export type TripIntent = "anywhere" | "cityBreak" | "sightseeing" | "beach" | "island" | "beachWeekend" | "weekend" | "longHaul";

export type DurationSource = "explicit" | "weekend" | "intent" | "cleared";

export type DurationRule = {
  label: string;
  ideal: [number, number];
  acceptable: [number, number];
  /** Shortest stay still recommended (badges, featured picks). */
  recommendedMin: number;
  /** Nights used when one concrete length must be queried (Calendar). */
  target: number;
};

export type DurationPolicy = DurationRule & {
  intent: TripIntent;
  source: DurationSource;
  /** Departure soon → proximity matters more than the perfect length. */
  lastMinute: boolean;
};

export const DEFAULT_DURATION_RULES: Record<TripIntent, DurationRule> = {
  anywhere: { label: "výlet kamkoliv", ideal: [2, 7], acceptable: [1, 10], recommendedMin: 2, target: 4 },
  cityBreak: { label: "city break", ideal: [2, 3], acceptable: [1, 5], recommendedMin: 2, target: 3 },
  sightseeing: { label: "poznávací výlet", ideal: [3, 5], acceptable: [2, 7], recommendedMin: 3, target: 4 },
  beach: { label: "dovolená u moře", ideal: [5, 8], acceptable: [4, 10], recommendedMin: 4, target: 7 },
  island: { label: "ostrov", ideal: [7, 10], acceptable: [5, 14], recommendedMin: 6, target: 7 },
  beachWeekend: { label: "víkend u moře", ideal: [3, 4], acceptable: [2, 4], recommendedMin: 3, target: 3 },
  weekend: { label: "víkend", ideal: [2, 3], acceptable: [1, 4], recommendedMin: 2, target: 2 },
  // Long-haul (Asia, the Americas …): flying 10+ hours for a few nights is not a trip worth recommending.
  longHaul: { label: "dálková cesta", ideal: [10, 21], acceptable: [7, 28], recommendedMin: 7, target: 14 },
};

const INTENT_ENV: Record<TripIntent, string> = {
  anywhere: "DURATION_POLICY_ANYWHERE",
  cityBreak: "DURATION_POLICY_CITY_BREAK",
  sightseeing: "DURATION_POLICY_SIGHTSEEING",
  beach: "DURATION_POLICY_BEACH",
  island: "DURATION_POLICY_ISLAND",
  beachWeekend: "DURATION_POLICY_BEACH_WEEKEND",
  weekend: "DURATION_POLICY_WEEKEND",
  longHaul: "DURATION_POLICY_LONG_HAUL",
};

/**
 * Rules with optional env overrides of the ideal range, e.g.
 * DURATION_POLICY_BEACH="5-8". Invalid values are ignored; the acceptable
 * range always contains the ideal one.
 */
export function durationRules(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): Record<TripIntent, DurationRule> {
  const rules = { ...DEFAULT_DURATION_RULES };
  for (const intent of Object.keys(INTENT_ENV) as TripIntent[]) {
    const match = env[INTENT_ENV[intent]]?.match(/^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/);
    if (!match) continue;
    const lo = Math.max(1, Math.min(Number(match[1]), Number(match[2])));
    const hi = Math.min(30, Math.max(Number(match[1]), Number(match[2])));
    const base = rules[intent];
    rules[intent] = {
      ...base,
      ideal: [lo, hi],
      acceptable: [Math.min(base.acceptable[0], lo), Math.max(base.acceptable[1], hi)],
      recommendedMin: Math.min(base.recommendedMin, lo),
      target: Math.min(hi, Math.max(lo, base.target)),
    };
  }
  return rules;
}

/** Minimal request shape the policy needs (avoids a dependency on the full request type). */
export type DurationContext = {
  wish?: string;
  destinationMode?: string;
  exploreInterest?: string;
  weekendOnly?: boolean;
  dateFrom?: string;
  dateTo?: string;
  /** Long-haul region or destination (see longHaul.ts) — computed by the caller. */
  longHaul?: boolean;
};

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/** Trip intent from the wish and explicit filters — never from destination traits. */
export function detectTripIntent(ctx: DurationContext, length?: ParsedTripLength): TripIntent {
  const text = normalize(ctx.wish ?? "");
  const weekend = length?.kind === "weekend" || Boolean(ctx.weekendOnly);
  const beach = ctx.destinationMode === "sea" || ctx.exploreInterest === "beaches";
  // A weekend phrase stays a weekend; otherwise a long-haul trip needs long-haul lengths.
  if (ctx.longHaul && !weekend) return "longHaul";
  if (/\bostrov\w*/.test(text)) return "island";
  if (beach) return weekend ? "beachWeekend" : "beach";
  if (weekend) return "weekend";
  if (/\b(pamatk\w*|prohlid\w*|poznavac\w*|sightseeing)\b/.test(text)) return "sightseeing";
  if (ctx.destinationMode === "cityBreak") return "cityBreak";
  return "anywhere";
}

const DAY_MS = 86400000;

export function isLastMinute(ctx: DurationContext, now: Date = new Date()): boolean {
  if (/\blast\s*-?\s*minute\b/.test(normalize(ctx.wish ?? ""))) return true;
  if (!ctx.dateTo) return false;
  return new Date(`${ctx.dateTo}T00:00:00Z`).getTime() - now.getTime() <= 21 * DAY_MS;
}

/**
 * Resolves the policy. `explicitNights` (wish numbers, advanced filters,
 * discovery profiles) always wins: then ideal = acceptable = the user's range.
 */
export function resolveDurationPolicy(
  ctx: DurationContext,
  options: { length?: ParsedTripLength; explicitNights?: [number, number]; cleared?: boolean; rules?: Record<TripIntent, DurationRule>; now?: Date } = {},
): DurationPolicy {
  const rules = options.rules ?? durationRules();
  const intent = detectTripIntent(ctx, options.length);
  const rule = rules[intent];
  const lastMinute = isLastMinute(ctx, options.now);

  if (options.explicitNights) {
    const [lo, hi] = options.explicitNights[0] <= options.explicitNights[1] ? options.explicitNights : [options.explicitNights[1], options.explicitNights[0]];
    return {
      intent,
      source: "explicit",
      lastMinute,
      label: rule.label,
      ideal: [lo, hi],
      acceptable: [lo, hi],
      recommendedMin: lo,
      target: Math.min(hi, Math.max(lo, Math.round((lo + hi) / 2))),
    };
  }
  if (options.cleared) return { ...rule, intent, source: "cleared", lastMinute, acceptable: [Math.min(2, rule.ideal[0]), Math.max(14, rule.ideal[1])] };
  if (options.length?.kind === "weekend" && options.length.extended) {
    // "prodloužený víkend": 3–4 nights whatever the destination type.
    return { ...rule, intent, source: "weekend", lastMinute, ideal: [3, 4], acceptable: [2, 4], recommendedMin: 3, target: 3 };
  }
  return { ...rule, intent, source: options.length?.kind === "weekend" ? "weekend" : "intent", lastMinute };
}

// ── Duration suitability (bounded, isolated) ─────────────────────────────────

/** Optional extra information about a concrete itinerary. */
export type StayFacts = {
  nights: number;
  /** Hours between arrival at the destination and the return departure; undefined = unknown. */
  usableHours?: number;
};

/**
 * 0–1 suitability of a stay for the policy. 1 inside the ideal range, falls by
 * 0.2 per night outside it, 0 outside the acceptable range. Usable destination
 * time is an extension point: when known and clearly shorter than the nights
 * suggest (late arrival, early return), up to 0.15 is deducted; unknown times
 * never count as bad.
 */
export function durationSuitability(stay: StayFacts, policy: Pick<DurationPolicy, "ideal" | "acceptable">): number {
  const { nights } = stay;
  if (!Number.isFinite(nights) || nights <= 0) return 0;
  if (nights < policy.acceptable[0] || nights > policy.acceptable[1]) return 0;
  const distance = nights < policy.ideal[0] ? policy.ideal[0] - nights : nights > policy.ideal[1] ? nights - policy.ideal[1] : 0;
  let score = Math.max(0.1, 1 - distance * 0.2);
  if (stay.usableHours !== undefined && Number.isFinite(stay.usableHours)) {
    const expected = Math.max(1, nights) * 24;
    const shortfall = Math.max(0, expected - 12 - stay.usableHours) / expected;
    score -= Math.min(0.15, shortfall * 0.5);
  }
  return Math.round(Math.max(0, Math.min(1, score)) * 100) / 100;
}

export function isRecommendedStay(stay: StayFacts, policy: Pick<DurationPolicy, "ideal" | "acceptable" | "recommendedMin">): boolean {
  return stay.nights >= policy.recommendedMin && durationSuitability(stay, policy) >= 0.6;
}

/**
 * Bounded ranking adjustment (−8 … 0 points) applied on top of the unchanged
 * global score when ordering *relevant* results. Never used for "nejlevnější".
 */
export function suitabilityRankAdjustment(suitability: number): number {
  return Math.round((Math.max(0, Math.min(1, suitability)) - 1) * 8);
}

/** Usable time at the destination from known local times ("" = unknown). */
export function usableDestinationHours(trip: { dates: { depart: string; return: string }; outboundSegments?: Array<{ arrivalDateTime: string }>; returnTime?: string }): number | undefined {
  const arrival = trip.outboundSegments?.[trip.outboundSegments.length - 1]?.arrivalDateTime;
  if (!arrival || !trip.returnTime || !/^\d{2}:\d{2}$/.test(trip.returnTime)) return undefined;
  const start = new Date(`${arrival}Z`).getTime();
  const end = new Date(`${trip.dates.return}T${trip.returnTime}:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return undefined;
  return Math.round((end - start) / 3600000);
}

/** Policy for browsing the general catalogue (no wish): "anywhere". */
export const CATALOGUE_BROWSE_POLICY: Pick<DurationPolicy, "ideal" | "acceptable" | "recommendedMin"> = DEFAULT_DURATION_RULES.anywhere;

/**
 * Representative offer of a destination: the cheapest one, unless its stay is
 * not ideal — length outside the ideal range, or known usable time clearly
 * shorter than the nights suggest (arrival at midnight, return at 6 am) — and
 * an ideal date costs at most 10 % (min. 300 Kč) more. Price-first stays the
 * rule; unknown times never count against an offer; nothing is removed.
 */
export function pickRepresentative<T extends { priceCzk: number; nights: number }>(
  offers: T[],
  policy: Pick<DurationPolicy, "ideal" | "acceptable"> = CATALOGUE_BROWSE_POLICY,
  stayOf: (offer: T) => StayFacts = (offer) => ({ nights: offer.nights }),
): T {
  const cheapest = offers.reduce((best, offer) => (offer.priceCzk < best.priceCzk ? offer : best));
  const ideal = (o: T) => durationSuitability(stayOf(o), policy) >= 1;
  if (ideal(cheapest)) return cheapest;
  const tolerance = Math.max(300, cheapest.priceCzk * 0.1);
  const suited = offers
    .filter((o) => ideal(o) && o.priceCzk <= cheapest.priceCzk + tolerance)
    .sort((a, b) => a.priceCzk - b.priceCzk)[0];
  return suited ?? cheapest;
}

/** True when the stay includes a Friday or Saturday night (a real weekend trip). */
export function spansWeekend(depart: string, returnDate: string): boolean {
  const start = new Date(`${depart}T00:00:00Z`).getTime();
  const end = new Date(`${returnDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  for (let t = start, i = 0; t < end && i < 31; t += 86400000, i++) {
    const weekday = new Date(t).getUTCDay();
    if (weekday === 5 || weekday === 6) return true;
  }
  return false;
}
