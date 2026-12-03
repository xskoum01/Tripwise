import { formatCzk, formatDuration } from "@/lib/format/czech";
import type { FlightSegment } from "@/lib/search/types";
import { journeyDurationMinutes } from "./journey";

/**
 * Flight variant selection for ONE route and date pair: which complete round
 * trip to recommend, which is cheapest and which is most comfortable.
 *
 * Deterministic and isolated from the global search scoring weights. Only
 * genuine provider combinations are compared (each candidate carries its own
 * round-trip price); nothing is combined or estimated here.
 */

export type VariantPolicy = {
  /** A more comfortable itinerary may cost at most this share more than the cheapest… */
  maxPremiumRatio: number;
  /** …and at most this many CZK more per person (both must hold). */
  maxPremiumCzk: number;
  /** Shorter door-to-door time that counts as a meaningful comfort gain on its own. */
  minDurationGainMinutes: number;
};

export const DEFAULT_VARIANT_POLICY: VariantPolicy = { maxPremiumRatio: 0.15, maxPremiumCzk: 500, minDurationGainMinutes: 120 };

export type VariantInput = { priceCzk: number; outbound: FlightSegment[]; inbound: FlightSegment[] };

export type VariantMetrics = {
  stops: number;
  direct: boolean;
  /** Door to door, both directions, layovers included; undefined when any piece is unknown. */
  durationMinutes?: number;
  /** A layover that spans midnight (local time at the connecting airport). */
  overnight: boolean;
};

export type VariantRole = "recommended" | "cheapest" | "comfortable";

export const VARIANT_ROLE_LABEL: Record<VariantRole, string> = {
  recommended: "Doporučená",
  cheapest: "Nejlevnější",
  comfortable: "Nejpohodlnější",
};

export type RankedVariant<T> = { item: T; role: VariantRole; metrics: VariantMetrics; note: string };

function overnightLayover(segments: FlightSegment[]): boolean {
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].departureDateTime.slice(0, 10) > segments[i - 1].arrivalDateTime.slice(0, 10)) return true;
  }
  return false;
}

export function variantMetrics(input: VariantInput): VariantMetrics {
  const stops = Math.max(0, input.outbound.length - 1) + Math.max(0, input.inbound.length - 1);
  const out = journeyDurationMinutes(input.outbound);
  const back = journeyDurationMinutes(input.inbound);
  return {
    stops,
    direct: stops === 0,
    durationMinutes: out !== undefined && back !== undefined ? out + back : undefined,
    overnight: overnightLayover(input.outbound) || overnightLayover(input.inbound),
  };
}

/** Negative when `a` is more comfortable: fewer connections, no overnight layover, shorter journey. */
function compareComfort(a: VariantMetrics, b: VariantMetrics): number {
  if (a.stops !== b.stops) return a.stops - b.stops;
  if (a.overnight !== b.overnight) return a.overnight ? 1 : -1;
  if (a.durationMinutes !== undefined && b.durationMinutes !== undefined) return a.durationMinutes - b.durationMinutes;
  return 0;
}

/** Is `better` a comfort gain worth paying for over `base`? */
function meaningfullyMoreComfortable(better: VariantMetrics, base: VariantMetrics, policy: VariantPolicy): boolean {
  if (better.stops < base.stops) return true;
  if (better.stops > base.stops) return false;
  if (base.overnight && !better.overnight) return true;
  return better.durationMinutes !== undefined && base.durationMinutes !== undefined && base.durationMinutes - better.durationMinutes >= policy.minDurationGainMinutes;
}

function withinPremium(price: number, cheapest: number, policy: VariantPolicy): boolean {
  return price - cheapest <= policy.maxPremiumCzk && price <= cheapest * (1 + policy.maxPremiumRatio);
}

function describe(metrics: VariantMetrics): string {
  const connection = metrics.direct ? "přímé lety" : `${metrics.stops} ${metrics.stops === 1 ? "přestup" : metrics.stops < 5 ? "přestupy" : "přestupů"}`;
  const duration = formatDuration(metrics.durationMinutes);
  return [connection, metrics.overnight ? "přestup přes noc" : undefined, duration ? `celkem ${duration}` : undefined].filter(Boolean).join(" · ");
}

/**
 * Up to three distinct variants in the order Doporučená, Nejlevnější,
 * Nejpohodlnější. Only complete itineraries (both directions known) take part;
 * a single candidate (or none) gives no variants to choose from.
 */
export function rankVariants<T>(
  items: T[],
  view: (item: T) => VariantInput,
  options: { policy?: VariantPolicy; directOnly?: boolean } = {},
): RankedVariant<T>[] {
  const policy = options.policy ?? DEFAULT_VARIANT_POLICY;
  const candidates = items
    .map((item) => ({ item, input: view(item) }))
    .filter(({ input }) => input.outbound.length > 0 && input.inbound.length > 0 && input.priceCzk > 0)
    .map(({ item, input }) => ({ item, price: input.priceCzk, metrics: variantMetrics(input) }))
    .filter((c) => !options.directOnly || c.metrics.direct);
  if (candidates.length === 0) return [];

  const byPrice = [...candidates].sort((a, b) => a.price - b.price || compareComfort(a.metrics, b.metrics));
  const cheapest = byPrice[0];
  const byComfort = [...candidates].sort((a, b) => compareComfort(a.metrics, b.metrics) || a.price - b.price);

  const upgrade = byComfort.find((c) => c !== cheapest && withinPremium(c.price, cheapest.price, policy) && meaningfullyMoreComfortable(c.metrics, cheapest.metrics, policy));
  const recommended = upgrade ?? cheapest;
  const comfortable = byComfort[0];

  const out: RankedVariant<T>[] = [];
  const premium = (c: typeof cheapest) => c.price - cheapest.price;
  out.push({
    item: recommended.item,
    role: "recommended",
    metrics: recommended.metrics,
    note: recommended === cheapest ? `${describe(recommended.metrics)} · nejnižší cena` : `${describe(recommended.metrics)} · jen o ${formatCzk(premium(recommended))} dráž`,
  });
  if (cheapest !== recommended) {
    out.push({ item: cheapest.item, role: "cheapest", metrics: cheapest.metrics, note: `${describe(cheapest.metrics)} · o ${formatCzk(premium(recommended))} levnější` });
  }
  if (comfortable !== recommended && comfortable !== cheapest && meaningfullyMoreComfortable(comfortable.metrics, recommended.metrics, policy)) {
    out.push({ item: comfortable.item, role: "comfortable", metrics: comfortable.metrics, note: `${describe(comfortable.metrics)} · o ${formatCzk(premium(comfortable))} dráž než nejlevnější` });
  }
  return out;
}

/** The variant Tripwise recommends among `items` (undefined when none is complete). */
export function recommendedVariant<T>(items: T[], view: (item: T) => VariantInput, options?: { policy?: VariantPolicy; directOnly?: boolean }): T | undefined {
  return rankVariants(items, view, options)[0]?.item;
}
