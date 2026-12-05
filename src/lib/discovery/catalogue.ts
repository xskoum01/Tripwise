import type { ItineraryOption } from "@/lib/search/types";
import { itinerarySignature, shortHash } from "@/lib/flights/itinerarySignature";
import { isRealPricedItinerary } from "./eligibility";
import { computeExpiry, offerFromItinerary } from "./offerFactory";
import { defaultCatalogueAdmission, isSupplementaryProvider, type CatalogueAdmission } from "./sourcePolicy";
import type { CatalogueOffer, CatalogueState, DiscoverySource, OfferFreshness } from "./types";

/**
 * Pure catalogue operations (no I/O): merge/deduplicate, freshness, expiry
 * and pruning. Persistence lives in `repository.ts`, orchestration in
 * `scanner.ts` / `ingest.ts`.
 */

const HOUR_MS = 60 * 60 * 1000;
const MAX_PRICE_OBSERVATIONS = 40;
/** A repeated identical price is recorded at most this often. */
const SAME_PRICE_OBSERVATION_INTERVAL_MS = 6 * HOUR_MS;

export function emptyCatalogue(): CatalogueState {
  return { version: 1, offers: [] };
}

const AVAILABILITY_RANK: Record<string, number> = { verified: 3, indicative: 2, search: 1, fallback: 0, mock: -1 };

function mergeOffer(existing: CatalogueOffer, incoming: CatalogueOffer, ttlHours: number): CatalogueOffer {
  // An observation older than what we have (e.g. a catalogue copy echoed back
  // after a newer price refresh) only adds where it was seen — never changes the
  // price, freshness or history.
  if (Date.parse(incoming.lastCheckedAt) < Date.parse(existing.lastCheckedAt)) {
    return { ...existing, discoveredVia: [...new Set([...existing.discoveredVia, ...incoming.discoveredVia])] };
  }
  const incomingRank = AVAILABILITY_RANK[incoming.source.availabilityStatus] ?? 0;
  const existingRank = AVAILABILITY_RANK[existing.source.availabilityStatus] ?? 0;
  const sameProvider = incoming.source.provider === existing.source.provider;
  // A supplementary cached price (Travelpayouts) never replaces what another
  // provider observed: a different market/agency price would read as a change.
  if (!sameProvider && isSupplementaryProvider(incoming.source.provider)) {
    return { ...existing, discoveredVia: [...new Set([...existing.discoveredVia, ...incoming.discoveredVia])] };
  }
  // Never downgrade a verified offer to a weaker source for the same trip.
  const takeIncoming = incomingRank >= existingRank || sameProvider;
  const base = takeIncoming ? incoming : existing;

  const last = existing.priceHistory[existing.priceHistory.length - 1];
  const observation = incoming.priceHistory[incoming.priceHistory.length - 1];
  const shouldRecord =
    takeIncoming &&
    observation !== undefined &&
    (!last || last.priceCzk !== observation.priceCzk || new Date(observation.at).getTime() - new Date(last.at).getTime() >= SAME_PRICE_OBSERVATION_INTERVAL_MS);
  const priceHistory = shouldRecord ? [...existing.priceHistory, observation].slice(-MAX_PRICE_OBSERVATIONS) : existing.priceHistory;

  return {
    ...base,
    id: existing.id,
    // Keep richer weather / flight detail when the new observation lacks it.
    weather: incoming.weather ?? existing.weather,
    flight: richerFlight(existing.flight, incoming.flight, takeIncoming ? incoming.flight : existing.flight),
    firstSeenAt: existing.firstSeenAt,
    lastCheckedAt: incoming.lastCheckedAt,
    expiresAt: computeExpiry(incoming.lastCheckedAt, base.departDate, ttlHours),
    discoveredVia: [...new Set([...existing.discoveredVia, ...incoming.discoveredVia])],
    priceHistory,
  };
}

const COMPLETENESS_RANK = { "price-only": 0, "outbound-only": 1, complete: 2 } as const;

/** Keep the most detailed flight information; between equals prefer the newer one. */
function richerFlight(existing: CatalogueOffer["flight"], incoming: CatalogueOffer["flight"], preferred: CatalogueOffer["flight"]): CatalogueOffer["flight"] {
  const rank = (f: CatalogueOffer["flight"]) => COMPLETENESS_RANK[f.completeness ?? (f.outbound.length > 0 && f.inbound.length > 0 ? "complete" : "price-only")];
  if (rank(incoming) > rank(existing)) return incoming;
  if (rank(existing) > rank(incoming)) return existing;
  return preferred;
}

/**
 * The base id (route + dates + airline) is shared by every flight combination
 * of the same airline(s). Two *different* complete itineraries must not
 * overwrite each other, so a second concrete itinerary gets the base id plus a
 * short hash of its segments. The first one keeps the base id (existing links,
 * favourites and watched trips stay valid); an offer without known segments is
 * upgraded in place as before.
 */
export function withVariantId(incoming: CatalogueOffer, byId: Map<string, CatalogueOffer>): CatalogueOffer {
  const existing = byId.get(incoming.id);
  const signature = itinerarySignature(incoming.flight.outbound, incoming.flight.inbound);
  if (!existing || !signature) return incoming;
  const existingSignature = itinerarySignature(existing.flight.outbound, existing.flight.inbound);
  if (!existingSignature || existingSignature === signature) return incoming;
  return { ...incoming, id: `${incoming.id}-v${shortHash(signature)}` };
}

/**
 * Providers spell the same airline combination differently (Explore "Eurowings
 * and Vueling", Google Flights "Eurowings + Vueling"), which gave one trip two
 * ids: the price-only Explore copy was never upgraded by the complete Flights
 * itinerary. Same route, dates and airline set → the stored id is reused.
 */
function airlineSet(airline: string): string {
  return airline
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .split(/\s*(?:\+|,|&|\band\b|\ba\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .sort()
    .join("+");
}

function tripAirlineKey(offer: Pick<CatalogueOffer, "origin" | "destinationCode" | "departDate" | "returnDate" | "flight">): string {
  return `${offer.origin}|${offer.destinationCode}|${offer.departDate}|${offer.returnDate}|${airlineSet(offer.flight.airline)}`;
}

export function withStoredAlias(incoming: CatalogueOffer, byId: Map<string, CatalogueOffer>, byTripAirline: Map<string, string>): CatalogueOffer {
  if (byId.has(incoming.id)) return incoming;
  const alias = byTripAirline.get(tripAirlineKey(incoming));
  return alias ? { ...incoming, id: alias } : incoming;
}

export type MergeResult = { state: CatalogueState; added: number; updated: number };

/**
 * Adds real priced itineraries to the catalogue, deduplicating by offer id.
 * `admit` decides which sources may be stored (default: the configured
 * supplementary-source policy, see sourcePolicy.ts).
 */
export function mergeItineraries(
  state: CatalogueState,
  itineraries: ItineraryOption[],
  options: { now: Date; source: DiscoverySource; ttlHours: number; admit?: CatalogueAdmission },
): MergeResult {
  const admit = options.admit ?? defaultCatalogueAdmission();
  const byId = new Map(state.offers.map((offer) => [offer.id, offer] as const));
  const byTripAirline = new Map<string, string>();
  for (const offer of state.offers) if (!byTripAirline.has(tripAirlineKey(offer))) byTripAirline.set(tripAirlineKey(offer), offer.id);
  let added = 0;
  let updated = 0;

  for (const trip of itineraries) {
    if (!isRealPricedItinerary(trip) || !admit(trip)) continue;
    const incoming = withVariantId(withStoredAlias(offerFromItinerary(trip, options), byId, byTripAirline), byId);
    const existing = byId.get(incoming.id);
    if (existing) {
      byId.set(incoming.id, mergeOffer(existing, incoming, options.ttlHours));
      updated += 1;
    } else {
      byId.set(incoming.id, incoming);
      if (!byTripAirline.has(tripAirlineKey(incoming))) byTripAirline.set(tripAirlineKey(incoming), incoming.id);
      added += 1;
    }
  }

  return { state: { ...state, offers: [...byId.values()] }, added, updated };
}

export function isExpired(offer: CatalogueOffer, now: Date): boolean {
  return new Date(offer.expiresAt).getTime() <= now.getTime();
}

export function freshnessOf(offer: CatalogueOffer, now: Date): OfferFreshness {
  if (isExpired(offer, now)) return "expired";
  const ageHours = (now.getTime() - new Date(offer.lastCheckedAt).getTime()) / HOUR_MS;
  if (ageHours < 12) return "fresh";
  if (ageHours < 36) return "aging";
  return "stale";
}

export type ExpireResult = { state: CatalogueState; expired: number; pruned: number };

/** Counts newly expired offers and removes offers expired longer than `pruneAfterDays`. */
export function pruneExpired(state: CatalogueState, now: Date, pruneAfterDays: number, previouslyActiveIds?: Set<string>): ExpireResult {
  const pruneBefore = now.getTime() - pruneAfterDays * 24 * HOUR_MS;
  let expired = 0;
  const offers = state.offers.filter((offer) => {
    const expiredNow = isExpired(offer, now);
    if (expiredNow && previouslyActiveIds?.has(offer.id)) expired += 1;
    return !(expiredNow && new Date(offer.expiresAt).getTime() < pruneBefore);
  });
  return { state: { ...state, offers }, expired, pruned: state.offers.length - offers.length };
}

export function activeOffers(state: CatalogueState, now: Date): CatalogueOffer[] {
  return state.offers.filter((offer) => !isExpired(offer, now));
}

export function priceChangeSinceFirstSeen(offer: CatalogueOffer): number | undefined {
  const first = offer.priceHistory[0];
  if (!first || offer.priceHistory.length < 2) return undefined;
  return offer.priceCzk - first.priceCzk;
}
