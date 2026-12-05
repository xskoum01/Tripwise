/**
 * Travelpayouts / Aviasales Data API shapes (documented fields only).
 * Source: support.travelpayouts.com "Aviasales Data API" (article 203956163).
 * Every field is optional: the cache returns what Aviasales users' searches
 * happened to record, and Tripwise must never invent what is missing.
 */

/** One ticket of `/aviasales/v3/prices_for_dates` (also `grouped_prices`, `get_special_offers`). */
export type TravelpayoutsTicket = {
  /** Requested / city code (e.g. MIL). */
  origin?: string;
  destination?: string;
  /** Actual airports of the cached ticket (e.g. MXP). */
  origin_airport?: string;
  destination_airport?: string;
  /** Ticket price in the requested currency. */
  price?: number;
  /** IATA code of the (marketing) carrier of the first flight. Says nothing about the return flight. */
  airline?: string;
  flight_number?: string | number;
  /** Local departure time of the outbound flight, with UTC offset. */
  departure_at?: string;
  /** Local departure time of the return flight, with UTC offset. Missing on one-way tickets. */
  return_at?: string;
  /** Connections outbound / back. Missing = unknown, never "direct". */
  transfers?: number;
  return_transfers?: number;
  duration?: number;
  /** Outbound / return travel time in minutes. */
  duration_to?: number;
  duration_back?: number;
  /** Path on aviasales.com (append to https://www.aviasales.com). */
  link?: string;
  /** Agency the price was found at. */
  gate?: string;
  /** When the price was found (v2/v3 latest-prices endpoints only). */
  found_at?: string;
};

export type TravelpayoutsPricesResponse = {
  success?: boolean;
  data?: TravelpayoutsTicket[] | null;
  currency?: string;
  error?: string;
};

/** Parameters of `/aviasales/v3/prices_for_dates` used by Tripwise. */
export type PricesForDatesQuery = {
  origin: string;
  destination?: string;
  /** YYYY-MM or YYYY-MM-DD. */
  departureAt: string;
  returnAt?: string;
  oneWay: boolean;
  direct: boolean;
  limit: number;
};
