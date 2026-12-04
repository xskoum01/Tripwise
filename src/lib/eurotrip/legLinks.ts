import { buildBookingLink, destinationKindFor, type AccommodationPresetId, type BookingLink } from "@/lib/accommodation/booking";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { airlineByName, directionCarrier } from "@/lib/flights/carriers";
import { googleFlightsOneWayUrl } from "@/lib/flights/flightLink";
import { buildAirlineOneWayLink } from "@/lib/search/airlineLinks";
import type { EurotripLeg, Stay } from "./types";

/**
 * Where to buy one Eurotrip leg (client-safe). Each leg is a separate ticket:
 *   airline-search   — the airline's one-way search, pre-filled with route, date and passengers
 *   airline-homepage — the airline's website (no reliable pre-filled link)
 *   google-flights   — Google Flights one-way search (several airlines or unknown airline)
 * Links open searches, never a "price-guaranteed" offer — the price we show is indicative.
 */

export type LegLinkKind = "airline-search" | "airline-homepage" | "google-flights";

export type LegBooking = {
  primary: { url: string; label: string; kind: LegLinkKind; note: string };
  /** Google Flights one-way search, always offered as the comparison. */
  google: string;
  airlineName?: string;
};

const NOTES: Record<LegLinkKind, string> = {
  "airline-search": "jednosměrné vyhledávání u aerolinky, předvyplněné",
  "airline-homepage": "web aerolinky, trasu a datum zadej ručně",
  "google-flights": "jednosměrné vyhledávání na Google Flights",
};

function airlineOf(leg: EurotripLeg) {
  if (leg.segments && leg.segments.length > 0) {
    const carrier = directionCarrier(leg.segments);
    return carrier.kind === "single" ? carrier.carrier.marketing : undefined;
  }
  // Price-only: only a single named airline may stand for the leg.
  if (!leg.airline || /,|\+|\sand\s|\sa\s/.test(leg.airline)) return undefined;
  return airlineByName(leg.airline);
}

export function legBooking(leg: EurotripLeg, adults = 1): LegBooking {
  const google = googleFlightsOneWayUrl(leg.from, leg.to, leg.date, adults);
  const airline = airlineOf(leg);
  if (airline) {
    const link = buildAirlineOneWayLink({ airlineId: airline.id, origin: leg.from, destination: leg.to, date: leg.date, adults });
    const kind: LegLinkKind = link.linkKind === "search" ? "airline-search" : "airline-homepage";
    return { primary: { url: link.url, label: `Otevřít u ${airline.name}`, kind, note: NOTES[kind] }, google, airlineName: airline.name };
  }
  return { primary: { url: google, label: "Otevřít na Google Flights", kind: "google-flights", note: NOTES["google-flights"] }, google, airlineName: leg.airline };
}

/**
 * Booking.com search for one stay: check-in on the real arrival date,
 * check-out on the onward departure date (verified parameters only, see accommodation/booking.ts).
 */
export function stayBookingLink(stay: Stay, adults: number, preset: AccommodationPresetId = "value"): BookingLink {
  const kind = destinationKindFor(getDestinationProfile(stay.code, { city: stay.city }).categories);
  return buildBookingLink({ destination: stay.city, checkIn: stay.arriveDate, checkOut: stay.departDate, adults, currency: "CZK" }, preset, kind);
}
