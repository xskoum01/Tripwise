/**
 * Ignav flight-fare API response shapes (only the fields Tripwise reads).
 * Docs: https://ignav.com/docs · OpenAPI: https://ignav.com/api/openapi.json
 */

export type IgnavPrice = {
  amount: number;
  currency: string;
  /** "verified" for exact searches; calendar prices are always "unverified". */
  status: "verified" | "unverified";
};

export type IgnavSegment = {
  marketing_carrier_code?: string;
  flight_number?: string;
  operating_carrier_name?: string;
  departure_airport: string;
  /** Airport-local time without offset, e.g. "2027-02-04T09:25:00". */
  departure_time_local: string;
  departure_time_utc?: string;
  arrival_airport: string;
  arrival_time_local: string;
  arrival_time_utc?: string;
  duration_minutes?: number;
  aircraft?: string;
};

export type IgnavLeg = {
  carrier?: string;
  duration_minutes?: number;
  segments: IgnavSegment[];
};

export type IgnavItinerary = {
  /** Whole-party fare in the market currency. */
  price: IgnavPrice;
  outbound: IgnavLeg;
  inbound?: IgnavLeg;
  cabin_class?: string;
  has_mixed_carriers?: boolean;
  ignav_id?: string;
};

export type IgnavFareResponse = {
  origin: string;
  destination: string;
  departure_date: string;
  return_date?: string;
  itineraries: IgnavItinerary[];
  /** UTC time Ignav finished retrieving the result; null when unknown. */
  observed_at: string | null;
};

export type IgnavCalendarDate = {
  departure_date: string;
  return_date?: string;
  /** Lowest whole-trip fare for the whole party, or null ("no_price"). */
  price: IgnavPrice | null;
  status?: "priced" | "no_price";
};

export type IgnavCalendarResponse = {
  origin: string;
  destination: string;
  dates: IgnavCalendarDate[];
  observed_at: string | null;
};

export type IgnavErrorBody = { error?: { type?: string; code?: string; message?: string; field?: string } };

/** Shared request fields (passengers, stops, market). */
export type IgnavQueryBase = {
  origin: string;
  destination: string;
  adults: number;
  /** 0, 1 or 2; undefined = any. */
  maxStops?: number;
};

export type IgnavRoundTripQuery = IgnavQueryBase & { departureDate: string; returnDate: string };

export type IgnavCalendarQuery = IgnavQueryBase & { from: string; to: string; stayDays: number };
