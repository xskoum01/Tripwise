/**
 * The price exactly as a provider returned it, before CZK normalisation and before the
 * per-person split. Tripwise compares prices per person (`priceCzk`); this record keeps the
 * provider's own figure so it can be audited, and says how many travellers it covers.
 *
 * Records written before `passengers` existed are legacy: their amount may be a party total
 * (SerpApi Flights/Calendar with adults > 1) or a per-person fare, so they are never split.
 */
export type ProviderPrice = {
  amount: number;
  currency: string;
  /** Travellers the amount covers (the queried `adults`). Missing on legacy records. */
  passengers?: number;
};

export function providerPrice(amount: number, currency: string, passengers: number): ProviderPrice {
  return { amount, currency, passengers: Math.max(1, Math.round(passengers)) };
}

/** The provider amount per traveller, or undefined for a legacy record whose basis is unknown. */
export function perPersonAmount(price: ProviderPrice | undefined): number | undefined {
  if (!price || price.passengers === undefined) return undefined;
  return price.amount / Math.max(1, price.passengers);
}

/** True when the record is a total for more than one traveller. */
export function isPartyTotal(price: ProviderPrice | undefined): boolean {
  return (price?.passengers ?? 1) > 1;
}
