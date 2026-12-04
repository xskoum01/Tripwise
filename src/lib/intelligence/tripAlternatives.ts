import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, originGenitive, pluralCz } from "@/lib/format/czech";
import { AIRPORT_COST_PROFILES } from "@/lib/search/airports";
import { usableDestinationHours } from "@/lib/search/durationPolicy";

/**
 * "Stojí za zvážení" — date, timing and airport alternatives for one trip,
 * derived only from offers Tripwise already holds for the same destination
 * (pure, no provider call). Every sentence states a difference between two
 * real offers; nothing is extrapolated. The selected offer always stays the
 * selection — an alternative is a suggestion, never a substitution.
 */

export type AlternativeKind = "cheaper-date" | "longer-stay" | "better-times" | "direct" | "other-airport";

export type TripAlternative = {
  kind: AlternativeKind;
  offer: CatalogueOffer;
  /** Short Czech headline ("Odlet o den později, úspora 800 Kč"). */
  title: string;
  /** What else changes, so the trade-off is visible. */
  detail: string;
  /** CZK per person: negative = cheaper than the selected offer. */
  priceDelta: number;
};

// Thresholds (documented in docs/SEARCH_INTELLIGENCE.md, Phase 3).
/** Departure at most this many days from the selected one counts as "nearby". */
export const NEARBY_DAYS = 3;
/** A cheaper date must save at least max(300 Kč, 10 %). */
export const MIN_SAVING_CZK = 300;
export const MIN_SAVING_SHARE = 0.1;
/** "Za podobnou cenu": at most max(150 Kč, 5 %) more. */
export const SIMILAR_PRICE_CZK = 150;
export const SIMILAR_PRICE_SHARE = 0.05;
/** A longer stay is suggested up to this many extra nights (5 → 7 nights, not a weekend → two weeks). */
export const MAX_EXTRA_NIGHTS = 3;
/** Better flight times: ≥ 8 more usable hours for at most max(400 Kč, 20 %) more. */
export const MIN_EXTRA_HOURS = 8;
export const TIMES_PREMIUM_CZK = 400;
export const TIMES_PREMIUM_SHARE = 0.2;
/** A direct flight for at most max(300 Kč, 10 %) more. */
export const DIRECT_PREMIUM_CZK = 300;
export const DIRECT_PREMIUM_SHARE = 0.1;
/** Another airport: the fare itself is ≥ max(300 Kč, 10 %) cheaper and still ≥ 300 Kč after the estimated ground-cost difference. */
export const MIN_AIRPORT_NET_SAVING_CZK = 300;

const DAY_MS = 86_400_000;
const dayShift = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

function shiftPhrase(days: number): string {
  if (days === 0) return "Stejný odlet";
  const n = Math.abs(days);
  const amount = n === 1 ? "den" : `${n} ${pluralCz(n, "den", "dny", "dní")}`;
  return `Odlet o ${amount} ${days > 0 ? "později" : "dříve"}`;
}

function nightsPhrase(delta: number): string {
  if (delta === 0) return "stejně nocí";
  const n = Math.abs(delta);
  return `o ${n} ${pluralCz(n, "noc", "noci", "nocí")} ${delta > 0 ? "delší" : "kratší"} pobyt`;
}

const hoursOf = (o: CatalogueOffer) =>
  usableDestinationHours({ dates: { depart: o.departDate, return: o.returnDate }, outboundSegments: o.flight.outbound, returnTime: o.flight.returnTime });

/** Estimated ground cost to the departure airport (per person, the same table as the trip cost estimate). */
const accessCost = (o: Pick<CatalogueOffer, "origin">) => AIRPORT_COST_PROFILES[o.origin]?.accessCostCzk;

function sameTrip(a: CatalogueOffer, b: CatalogueOffer): boolean {
  return a.origin === b.origin && a.departDate === b.departDate && a.returnDate === b.returnDate;
}

/**
 * Up to `limit` alternatives, at most one per kind, best benefit first.
 * `candidates` are offers for the same destination (any departure airport);
 * the caller decides which are valid (active, not expired). Another departure
 * airport is only suggested when it is in `allowedOrigins` (the user's
 * airports) — the selection is never widened silently.
 */
export function tripAlternatives(selected: CatalogueOffer, candidates: CatalogueOffer[], options: { limit?: number; allowedOrigins?: string[] } = {}): TripAlternative[] {
  const limit = options.limit ?? 3;
  const pool = candidates.filter((o) => o.id !== selected.id && o.city === selected.city && o.country === selected.country && o.priceCzk > 0);
  const price = selected.priceCzk;
  const sameOrigin = pool.filter((o) => o.origin === selected.origin && !sameTrip(o, selected));
  const nearby = (o: CatalogueOffer) => Math.abs(dayShift(selected.departDate, o.departDate)) <= NEARBY_DAYS;
  const found: TripAlternative[] = [];

  // 1. Cheaper nearby date, about the same stay.
  const minSaving = Math.max(MIN_SAVING_CZK, price * MIN_SAVING_SHARE);
  const cheaper = sameOrigin.filter((o) => nearby(o) && Math.abs(o.nights - selected.nights) <= 1 && price - o.priceCzk >= minSaving).sort((a, b) => a.priceCzk - b.priceCzk)[0];
  if (cheaper) {
    const delta = cheaper.nights - selected.nights;
    found.push({
      kind: "cheaper-date",
      offer: cheaper,
      title: `${shiftPhrase(dayShift(selected.departDate, cheaper.departDate))}, úspora ${formatCzk(price - cheaper.priceCzk)}`,
      detail: `${delta === 0 ? "Stejná délka pobytu" : capitalize(nightsPhrase(delta))}${arrivalNote(selected, cheaper)}.`,
      priceDelta: cheaper.priceCzk - price,
    });
  }

  // 2. Longer stay for about the same price.
  const similar = Math.max(SIMILAR_PRICE_CZK, price * SIMILAR_PRICE_SHARE);
  const longer = sameOrigin
    .filter((o) => nearby(o) && o.nights > selected.nights && o.nights - selected.nights <= MAX_EXTRA_NIGHTS && o.priceCzk - price <= similar)
    .sort((a, b) => b.nights - a.nights || a.priceCzk - b.priceCzk)[0];
  if (longer) {
    const diff = longer.priceCzk - price;
    found.push({
      kind: "longer-stay",
      offer: longer,
      title: `${capitalize(nightsPhrase(longer.nights - selected.nights))} ${diff <= 0 ? (diff < 0 ? `a o ${formatCzk(-diff)} levněji` : "za stejnou cenu") : `za ${formatCzk(diff)} navíc`}`,
      detail: `${shiftPhrase(dayShift(selected.departDate, longer.departDate))}${arrivalNote(selected, longer)}.`,
      priceDelta: diff,
    });
  }

  // 3. Better flight times (more usable time at the destination), known times only.
  const ownHours = hoursOf(selected);
  if (ownHours !== undefined) {
    const premiumCap = Math.max(TIMES_PREMIUM_CZK, price * TIMES_PREMIUM_SHARE);
    const better = sameOrigin
      .filter((o) => nearby(o) && o.nights === selected.nights && o.priceCzk - price <= premiumCap)
      .map((o) => ({ o, hours: hoursOf(o) }))
      .filter((x): x is { o: CatalogueOffer; hours: number } => x.hours !== undefined && x.hours - ownHours >= MIN_EXTRA_HOURS)
      .sort((a, b) => b.hours - a.hours || a.o.priceCzk - b.o.priceCzk)[0];
    if (better) {
      const diff = better.o.priceCzk - price;
      found.push({
        kind: "better-times",
        offer: better.o,
        title: `Lepší časy letů ${diff > 0 ? `za ${formatCzk(diff)} navíc` : diff < 0 ? `a o ${formatCzk(-diff)} levněji` : "za stejnou cenu"}`,
        detail: `O ${better.hours - ownHours} h víc v destinaci · ${shiftPhrase(dayShift(selected.departDate, better.o.departDate)).toLowerCase()}${arrivalNote(selected, better.o)}.`,
        priceDelta: diff,
      });
    }
  }

  // 4. Direct flight for a small premium (when the selected one has a connection).
  if (!selected.flight.direct) {
    const cap = Math.max(DIRECT_PREMIUM_CZK, price * DIRECT_PREMIUM_SHARE);
    const direct = pool.filter((o) => o.origin === selected.origin && o.flight.direct && nearby(o) && Math.abs(o.nights - selected.nights) <= 1 && o.priceCzk - price <= cap).sort((a, b) => a.priceCzk - b.priceCzk)[0];
    if (direct) {
      const diff = direct.priceCzk - price;
      found.push({
        kind: "direct",
        offer: direct,
        title: `Přímý let ${diff > 0 ? `za ${formatCzk(diff)} navíc` : diff < 0 ? `a o ${formatCzk(-diff)} levněji` : "za stejnou cenu"}`,
        detail: `${sameTrip(direct, selected) ? "Stejný termín" : `${shiftPhrase(dayShift(selected.departDate, direct.departDate))}, ${nightsPhrase(direct.nights - selected.nights)}`}${arrivalNote(selected, direct)}.`,
        priceDelta: diff,
      });
    }
  }

  // 5. Another departure airport — only when the ground cost of both airports is known.
  const ownAccess = accessCost(selected);
  if (ownAccess !== undefined) {
    const other = pool
      .filter((o) => o.origin !== selected.origin && (options.allowedOrigins?.includes(o.origin) ?? false) && nearby(o) && Math.abs(o.nights - selected.nights) <= 1 && accessCost(o) !== undefined)
      .map((o) => ({ o, net: price + ownAccess - (o.priceCzk + (accessCost(o) as number)) }))
      .filter((x) => price - x.o.priceCzk >= minSaving && x.net >= MIN_AIRPORT_NET_SAVING_CZK)
      .sort((a, b) => b.net - a.net)[0];
    if (other) {
      found.push({
        kind: "other-airport",
        offer: other.o,
        title: `Z ${originGenitive(other.o.origin)} o ${formatCzk(price - other.o.priceCzk)} levnější letenka`,
        detail: `S odhadem cesty na letiště (${formatCzk(accessCost(other.o))} místo ${formatCzk(ownAccess)}, ${travelTime(other.o.origin)}) asi o ${formatCzk(other.net)} levněji · ${shiftPhrase(dayShift(selected.departDate, other.o.departDate)).toLowerCase()}${arrivalNote(selected, other.o)}.`,
        priceDelta: other.o.priceCzk - price,
      });
    }
  }

  // One suggestion per offer (the strongest reason), cheapest benefit first.
  const seen = new Set<string>();
  return found.filter((a) => (seen.has(a.offer.id) ? false : (seen.add(a.offer.id), true))).slice(0, limit);
}

/** Another airport of the same city (Rome FCO vs CIA) is stated, never hidden. */
function arrivalNote(selected: CatalogueOffer, other: CatalogueOffer): string {
  return other.destinationCode !== selected.destinationCode ? ` · přílet na ${other.destinationCode} místo ${selected.destinationCode}` : "";
}

function travelTime(origin: string): string {
  const minutes = AIRPORT_COST_PROFILES[origin]?.accessTimeMinutes;
  return minutes === undefined ? "doba cesty neznámá" : `cesta asi ${Math.round((minutes / 60) * 2) / 2} h`.replace(".", ",");
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
