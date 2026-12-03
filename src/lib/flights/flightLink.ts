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
 *   3. homepage — official airline website + manual search instructions
 * Manual instructions are always produced so the user can recover when a
 * link stops working.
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

export type ManualSearchInstructions = {
  steps: string[];
  copyText: string;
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

function websiteHost(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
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
    note: "Pro tuto aerolinku neumíme předvyplnit vyhledávání. Podle návodu níže najdeš let ručně za minutu.",
    airlineName,
    airlineWebsite: airline?.websiteUrl,
  };
}

function googleFlightsSearchUrl(offer: CatalogueOffer, adults: number): string {
  const q = `Flights from ${offer.origin} to ${offer.destinationCode} on ${offer.departDate} through ${offer.returnDate}${adults > 1 ? ` for ${adults} adults` : ""}`;
  return `https://www.google.com/travel/flights?${new URLSearchParams({ q, hl: "cs", curr: "CZK" }).toString()}`;
}

export function buildManualInstructions(offer: CatalogueOffer, link: FlightLink, adults = 1): ManualSearchInstructions {
  const destination = getDestinationProfile(offer.destinationCode, { city: offer.city, country: offer.country });
  const site = websiteHost(link.airlineWebsite ?? link.url) ?? link.airlineName;
  const outNo = offer.flight.outbound.map((s) => s.flightNumber).filter(Boolean).join(", ");
  const inNo = offer.flight.inbound.map((s) => s.flightNumber).filter(Boolean).join(", ");
  const route = `${originName(offer.origin)} (${offer.origin}) → ${destination.city} (${offer.destinationCode})`;
  const passengers = adults === 1 ? "1 dospělý" : `${adults} dospělí`;

  const steps = [
    `Otevři ${site} a zvol zpáteční let.`,
    `Zadej ${route}, odlet ${formatDayWithYear(offer.departDate)}, návrat ${formatDayWithYear(offer.returnDate)}, ${passengers}.`,
    outNo || inNo
      ? `Vyber lety ${[outNo && `${outNo} (tam, ${offer.flight.departureTime})`, inNo && `${inNo} (zpět, ${offer.flight.returnTime})`].filter(Boolean).join(" a ")}.`
      : offer.flight.departureTime ? `Vyber let s odletem kolem ${offer.flight.departureTime}${offer.flight.returnTime ? ` a návratem kolem ${offer.flight.returnTime}` : ""}.` : `Vyber nejlevnější let ${offer.flight.airline} (časy letu Tripwise zatím nezná).`,
    `Tripwise naposledy viděl cenu ${offer.priceCzk.toLocaleString("cs-CZ")} Kč za osobu. Pokud je teď vyšší, nabídka mohla zmizet nebo se změnila.`,
  ];

  const copyText = [
    `Let: ${route}`,
    `Aerolinka: ${link.airlineName}`,
    `Odlet: ${offer.departDate}${outNo ? ` · ${outNo}` : ""}${offer.flight.departureTime ? ` · ${offer.flight.departureTime}` : ""}`,
    `Návrat: ${offer.returnDate}${inNo ? ` · ${inNo}` : ""}${offer.flight.returnTime ? ` · ${offer.flight.returnTime}` : ""}`,
    `Cestující: ${passengers}`,
    `Naposledy viděná cena: ${offer.priceCzk.toLocaleString("cs-CZ")} Kč / os. (orientační)`,
  ].join("\n");

  return { steps, copyText };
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
