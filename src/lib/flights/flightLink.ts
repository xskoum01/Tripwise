import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatDayWithYear } from "@/lib/format/czech";
import { buildAirlineVerificationLink, extractIataFromFlightNumber } from "@/lib/search/airlineLinks";
import { AIRLINE_BY_IATA, AIRLINES, type AirlineDefinition } from "@/lib/search/airlines";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { originName } from "@/lib/format/czech";

/**
 * Chooses the best available flight link for an offer:
 *   1. exact    — a valid offer link from a verified provider (bookable offer)
 *   2. search   — airline search pre-filled with route, dates and passengers
 *   3. homepage — official airline website
 * buildFlightFallback() always gives the flight facts so the user can recover
 * when a link stops working.
 */

export type FlightLinkTier = "exact" | "search" | "google" | "homepage";

export type FlightLink = {
  tier: FlightLinkTier;
  url: string;
  label: string;
  note: string;
  airlineName: string;
  airlineWebsite?: string;
};

function findAirline(offer: CatalogueOffer): AirlineDefinition | undefined {
  const flightNumber = offer.flight.outbound[0]?.flightNumber;
  const iata = extractIataFromFlightNumber(flightNumber);
  if (iata) {
    const byIata = AIRLINE_BY_IATA.get(iata);
    if (byIata) return byIata;
  }
  const name = offer.flight.airline.toLowerCase();
  return AIRLINES.find((airline) => name.includes(airline.name.toLowerCase()) || airline.name.toLowerCase().includes(name));
}

export function resolveFlightLink(offer: CatalogueOffer, adults = 1): FlightLink {
  const airline = findAirline(offer);
  const airlineName = airline?.name ?? offer.flight.airline;

  if (offer.source.linkType === "exact" && offer.source.availabilityStatus === "verified" && offer.source.url) {
    return {
      tier: "exact",
      url: offer.source.url,
      label: `Otevřít nabídku u ${offer.source.sourceName}`,
      note: "Odkaz vede na konkrétní nabídku od poskytovatele. Cenu i dostupnost před platbou ještě jednou zkontroluj.",
      airlineName,
      airlineWebsite: airline?.websiteUrl,
    };
  }

  if (airline && airline.supportsSearchLink) {
    const link = buildAirlineVerificationLink({
      airlineId: airline.id,
      carrierName: airline.name,
      origin: offer.origin,
      destination: offer.destinationCode,
      departDate: offer.departDate,
      returnDate: offer.returnDate,
      adults,
      currency: "CZK",
    });
    if (link.linkKind === "search") {
      return {
        tier: "search",
        url: link.url,
        label: `Vyhledat let u ${airline.name}`,
        note: "Otevře vyhledávání u aerolinky s předvyplněnou trasou a termínem. Konkrétní let a cenu vyber na webu aerolinky.",
        airlineName,
        airlineWebsite: airline.websiteUrl,
      };
    }
  }

  if (offer.source.linkType === "search" && offer.source.url) {
    return {
      tier: "search",
      url: offer.source.url,
      label: `Vyhledat let u ${offer.source.sourceName}`,
      note: "Otevře předvyplněné vyhledávání. Konkrétní let a cenu ověř na webu.",
      airlineName,
      airlineWebsite: airline?.websiteUrl,
    };
  }

  // 3) Google Flights search: the exact search link Google returned, else a pre-filled one.
  const googleLink = offer.source.links?.googleFlights ?? googleFlightsSearchUrl(offer, adults);
  if (!airline?.websiteUrl || offer.flight.airline.includes(" and ") || offer.flight.airline.includes(" + ")) {
    return {
      tier: "google",
      url: googleLink,
      label: "Vyhledat na Google Flights",
      note: "Otevře Google Flights s trasou a termínem; odtud pokračuješ k aerolince.",
      airlineName,
      airlineWebsite: airline?.websiteUrl,
    };
  }

  const homepage = airline?.websiteUrl ?? offer.source.url;
  return {
    tier: "homepage",
    url: homepage,
    label: `Otevřít web ${airlineName}`,
    note: "Pro tuto aerolinku neumíme předvyplnit vyhledávání. Údaje o letu najdeš níže v „Nefunguje rezervační odkaz?“.",
    airlineName,
    airlineWebsite: airline?.websiteUrl,
  };
}

function googleFlightsSearchUrl(offer: CatalogueOffer, adults: number): string {
  const q = `Flights from ${offer.origin} to ${offer.destinationCode} on ${offer.departDate} through ${offer.returnDate}${adults > 1 ? ` for ${adults} adults` : ""}`;
  return `https://www.google.com/travel/flights?${new URLSearchParams({ q, hl: "cs", curr: "CZK" }).toString()}`;
}

/** Airline website for the fallback — pre-filled search when the airline supports it, else its homepage. */
export function airlineWebsiteLink(offer: CatalogueOffer, adults = 1): { url: string; label: string; prefilled: boolean } | undefined {
  const airline = findAirline(offer);
  if (!airline) return undefined;
  if (airline.supportsSearchLink) {
    const link = buildAirlineVerificationLink({
      airlineId: airline.id,
      carrierName: airline.name,
      origin: offer.origin,
      destination: offer.destinationCode,
      departDate: offer.departDate,
      returnDate: offer.returnDate,
      adults,
      currency: "CZK",
    });
    if (link.linkKind === "search") return { url: link.url, label: `Hledat let na webu ${airline.name}`, prefilled: true };
  }
  return airline.websiteUrl ? { url: airline.websiteUrl, label: `Otevřít web ${airline.name}`, prefilled: false } : undefined;
}

export type FlightFallbackLeg = { label: "Tam" | "Zpět"; date: string; time?: string; flightNumbers?: string };

/** "Nefunguje rezervační odkaz?" — the facts needed to find the same flight by hand. Only known data, nothing guessed. */
export type FlightFallback = {
  from: string;
  to: string;
  legs: FlightFallbackLeg[];
  passengers: string;
  airlineLink?: { url: string; label: string; prefilled: boolean };
};

function fallbackLeg(label: FlightFallbackLeg["label"], segments: CatalogueOffer["flight"]["outbound"], date: string, time: string): FlightFallbackLeg {
  const first = segments[0]?.departureDateTime;
  return {
    label,
    date: formatDayWithYear(first?.slice(0, 10) ?? date),
    time: first?.slice(11, 16) || time || undefined,
    flightNumbers: segments.map((s) => s.flightNumber).filter(Boolean).join(" + ") || undefined,
  };
}

export function buildFlightFallback(offer: CatalogueOffer, adults = 1): FlightFallback {
  const destination = getDestinationProfile(offer.destinationCode, { city: offer.city, country: offer.country });
  return {
    from: `${originName(offer.origin)} (${offer.origin})`,
    to: `${destination.city} (${offer.destinationCode})`,
    legs: [
      fallbackLeg("Tam", offer.flight.outbound, offer.departDate, offer.flight.departureTime),
      fallbackLeg("Zpět", offer.flight.inbound, offer.returnDate, offer.flight.returnTime),
    ],
    passengers: adults === 1 ? "1 dospělý" : `${adults} ${adults < 5 ? "dospělí" : "dospělých"}`,
    airlineLink: airlineWebsiteLink(offer, adults),
  };
}

/**
 * One wording for the flight CTA everywhere. Only a verified exact offer is a
 * "purchase"; everything else opens a search, Google Flights or the website.
 */
export function flightCtaLabel(link: FlightLink): string {
  switch (link.tier) {
    case "exact":
      return `Koupit u ${link.airlineName}`;
    case "search":
      return `Otevřít u ${link.airlineName}`;
    case "google":
      return "Otevřít na Google Flights";
    default:
      return `Web ${link.airlineName}`;
  }
}
