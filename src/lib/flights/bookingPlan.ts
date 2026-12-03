import type { CatalogueOffer } from "@/lib/discovery/types";
import { dateOf } from "@/lib/format/czech";
import { buildAirlineOneWayLink } from "@/lib/search/airlineLinks";
import type { FlightSegment } from "@/lib/search/types";
import { directionCarrier, type DirectionCarrier } from "./carriers";
import { flightCtaLabel, googleFlightsOneWayUrl, googleFlightsRoundTripUrl, resolveFlightLink, type FlightLink } from "./flightLink";

/**
 * How the flights of one offer can be booked.
 *
 *   single — one action covers the whole round trip (one airline sells both
 *            directions, a verified offer link, or not enough data to split).
 *   split  — outbound and return are sold by different airlines and no
 *            combined booking option is confirmed: one link per direction,
 *            plus Google Flights for the whole trip (it may still offer a
 *            combined purchase). Connecting segments inside one direction are
 *            never split into separate tickets.
 */
export type BookingPlan = { kind: "single"; link: FlightLink; cta: string } | { kind: "split"; directions: DirectionBooking[]; combined: CombinedBooking };

export type DirectionLinkKind = "airline-search" | "airline-homepage" | "google-flights";

export type DirectionBooking = {
  direction: "outbound" | "inbound";
  label: "Tam" | "Zpět";
  from: string;
  to: string;
  date: string; // YYYY-MM-DD, local departure date of the direction
  /** Airline selling the whole direction, when one does. */
  airlineName?: string;
  url: string;
  kind: DirectionLinkKind;
  cta: string;
  /** What the link opens — shown next to the action. */
  note: string;
};

export type CombinedBooking = { url: string; cta: string; note: string };

const LINK_NOTES: Record<DirectionLinkKind, string> = {
  "airline-search": "jednosměrné vyhledávání u aerolinky, předvyplněné",
  "airline-homepage": "web aerolinky, trasu a datum zadej ručně",
  "google-flights": "jednosměrné vyhledávání na Google Flights",
};

function directionBooking(
  direction: DirectionBooking["direction"],
  segments: FlightSegment[],
  carrier: DirectionCarrier,
  fallbackDate: string,
  adults: number,
): DirectionBooking {
  const from = segments[0].origin;
  const to = segments[segments.length - 1].destination;
  const date = dateOf(segments[0].departureDateTime) ?? fallbackDate;
  const base = { direction, label: direction === "outbound" ? "Tam" : "Zpět", from, to, date } as const;

  const airline = carrier.kind === "single" ? carrier.carrier.marketing : undefined;
  if (airline) {
    const link = buildAirlineOneWayLink({ airlineId: airline.id, origin: from, destination: to, date, adults });
    const kind: DirectionLinkKind = link.linkKind === "search" ? "airline-search" : "airline-homepage";
    return { ...base, airlineName: airline.name, url: link.url, kind, cta: `Otevřít u ${airline.name}`, note: LINK_NOTES[kind] };
  }
  return {
    ...base,
    airlineName: carrier.kind === "single" ? carrier.carrier.name : undefined,
    url: googleFlightsOneWayUrl(from, to, date, adults),
    kind: "google-flights",
    cta: "Otevřít na Google Flights",
    note: LINK_NOTES["google-flights"],
  };
}

export function resolveBookingPlan(offer: CatalogueOffer, adults = 1): BookingPlan {
  const single = (): BookingPlan => {
    const link = resolveFlightLink(offer, adults);
    return { kind: "single", link, cta: flightCtaLabel(link) };
  };

  const { outbound, inbound } = offer.flight;
  // A verified offer link covers the whole itinerary; one direction unknown → nothing to split.
  if (offer.source.linkType === "exact" && offer.source.availabilityStatus === "verified") return single();
  if (outbound.length === 0 || inbound.length === 0) return single();

  const out = directionCarrier(outbound);
  const back = directionCarrier(inbound);
  // Missing airline data: one Google Flights search for the trip (resolveFlightLink) rather than a guess.
  if (out.kind === "unknown" || back.kind === "unknown") return single();
  if (out.kind === "single" && back.kind === "single" && out.carrier.key === back.carrier.key) return single();
  // Several airlines in both directions: no airline sells either part on its own —
  // one Google Flights search for the whole trip beats two one-way searches.
  if (out.kind === "multi" && back.kind === "multi") return single();

  return {
    kind: "split",
    directions: [directionBooking("outbound", outbound, out, offer.departDate, adults), directionBooking("inbound", inbound, back, offer.returnDate, adults)],
    combined: {
      url: googleFlightsRoundTripUrl(offer, adults),
      cta: "Celá cesta na Google Flights",
      note: "zpáteční vyhledávání; může nabídnout i společný nákup",
    },
  };
}
