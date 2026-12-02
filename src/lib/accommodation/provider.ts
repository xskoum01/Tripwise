import type { AccommodationPresetId } from "./booking";

/**
 * Extension point for real hotel availability.
 *
 * Today Tripwise only builds pre-filled Booking.com search links and never
 * shows hotel names, prices or availability it has not fetched from a real
 * source. A future integration (e.g. an affiliate or partner API — paid
 * services need explicit approval first) implements this interface and the
 * trip detail page will render its results instead of the "no hotel data yet"
 * notice.
 */
export type AccommodationQuery = {
  destinationCode: string;
  city: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  rooms: number;
  preset: AccommodationPresetId;
};

export type AccommodationOffer = {
  id: string;
  name: string;
  area?: string;
  rating?: number;
  pricePerNightCzk: number;
  totalPriceCzk: number;
  priceStatus: "live" | "cached";
  checkedAt: string;
  url: string;
  photoUrl?: string;
};

export interface AccommodationProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: AccommodationQuery): Promise<AccommodationOffer[]>;
}

/** Default provider: no hotel data source is connected, so nothing is returned. */
export class NoAccommodationProvider implements AccommodationProvider {
  readonly name = "none";
  isConfigured(): boolean {
    return false;
  }
  async search(): Promise<AccommodationOffer[]> {
    return [];
  }
}
