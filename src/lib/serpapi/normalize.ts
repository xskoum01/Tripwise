import { providerPrice } from "@/lib/pricing/providerPrice";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { czechAirlineNames } from "@/lib/format/czech";
import { adaptGoogleFlightsUrl, buildGoogleFlightsUrl, type GoogleFlightsSearch } from "@/lib/flights/googleFlights";
import type { FlightSegment, ItineraryOption, OriginAirport } from "@/lib/search/types";
import { filterImplausibleExplore, type ExploreSanityOptions } from "./exploreSanity";

/**
 * Pure normalisation of SerpApi responses into Tripwise's itinerary model.
 * Rule: only map what the response contains — never invent times, flight
 * numbers, return legs or links.
 */

// ── Response shapes (only the fields Tripwise reads) ─────────────────────────

export type ExploreDestination = {
  name?: string;
  country?: string;
  destination_airport?: { code?: string; location?: string };
  start_date?: string;
  end_date?: string;
  flight_price?: number;
  flight_duration?: number;
  number_of_stops?: number;
  airline?: string;
  airline_code?: string;
  link?: string;
};

export type ExploreResponse = {
  destinations?: ExploreDestination[];
  start_date?: string;
  end_date?: string;
  flights?: Array<{ departure_airport?: { id?: string }; arrival_airport?: { id?: string }; price?: number; airline?: string; number_of_stops?: number; duration?: number }>;
  google_flights_link?: string;
  search_metadata?: { processed_at?: string; google_travel_explore_url?: string };
};

export type FlightSegmentRaw = {
  departure_airport?: { id?: string; name?: string; time?: string };
  arrival_airport?: { id?: string; name?: string; time?: string };
  duration?: number;
  airline?: string;
  flight_number?: string;
};

export type FlightOptionRaw = {
  flights?: FlightSegmentRaw[];
  layovers?: Array<{ duration?: number; id?: string }>;
  total_duration?: number;
  price?: number;
  type?: string;
  departure_token?: string;
  booking_token?: string;
};

export type FlightsResponse = {
  best_flights?: FlightOptionRaw[];
  other_flights?: FlightOptionRaw[];
  price_insights?: { lowest_price?: number; price_level?: string; typical_price_range?: number[] };
  search_metadata?: { processed_at?: string; google_flights_url?: string };
};

export type BookingResponse = {
  booking_options?: Array<{
    separate_tickets?: boolean;
    together?: BookingChoiceRaw;
    departing?: BookingChoiceRaw;
    returning?: BookingChoiceRaw;
  }>;
};

type BookingChoiceRaw = { book_with?: string; airline?: boolean; price?: number; booking_request?: { url?: string; post_data?: string } };

// ── Helpers ──────────────────────────────────────────────────────────────────

/** "2026-01-03 14:20:18 UTC" → ISO 8601 */
export function serpTimestampToIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const iso = value.replace(" UTC", "Z").replace(" ", "T");
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** "2027-01-15 09:25" → "2027-01-15T09:25:00" (local airport time, as shown by Google). */
export function serpLocalTime(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) return undefined;
  return `${value.replace(" ", "T")}:00`;
}

function nightsBetween(a: string, b: string): number {
  return Math.max(1, Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000));
}

function modeFor(categories: string[]): ItineraryOption["destinationMode"] {
  if (categories.includes("sea")) return "sea";
  if (categories.includes("city")) return "cityBreak";
  return "any";
}

function isPublicGoogleLink(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "www.google.com" && u.pathname.startsWith("/travel/");
  } catch {
    return false;
  }
}

// ── Google Travel Explore ────────────────────────────────────────────────────

export function exploreDestinationToItinerary(dest: ExploreDestination, origin: OriginAirport, ctx: { currency: string; processedAt?: string }): ItineraryOption | undefined {
  const code = dest.destination_airport?.code;
  if (!code || !dest.start_date || !dest.end_date || typeof dest.flight_price !== "number" || dest.flight_price <= 0) return undefined;

  const profile = getDestinationProfile(code, { city: dest.destination_airport?.location ?? dest.name, country: dest.country });
  const nights = nightsBetween(dest.start_date, dest.end_date);
  const link = isPublicGoogleLink(dest.link) ? dest.link : undefined;
  const mode = modeFor(profile.categories);

  return {
    id: `serpapi-explore-${origin}-${code}-${dest.start_date}-${dest.end_date}`,
    provider: "serpapi-explore",
    source: "Google Flights",
    availabilityStatus: "indicative",
    priceStatus: "cached",
    sourceConfidence: "cached",
    completeness: "price-only",
    linkType: "search",
    linkNote: "Orientační cena z Google Travel Explore. Konkrétní lety a aktuální cenu načteš v detailu výletu.",
    availabilityNote: "Orientační cena z Google Travel Explore — časy letů a dostupnost nejsou ověřené.",
    origin,
    destinationAirportCode: code,
    destination: profile.city,
    country: profile.country,
    destinationType: mode,
    destinationMode: mode,
    dates: { depart: dest.start_date, return: dest.end_date },
    month: Number(dest.start_date.slice(5, 7)),
    nights,
    totalPrice: Math.round(dest.flight_price),
    currency: ctx.currency,
    originalPrice: providerPrice(dest.flight_price, ctx.currency, 1),
    airline: dest.airline ? czechAirlineNames(dest.airline) : "Letecká společnost",
    sourceUrl: link ?? buildGoogleFlightsUrl({ tripType: "round-trip", origin, destination: code, departDate: dest.start_date, returnDate: dest.end_date, adults: 1 }),
    deepLink: link,
    publicLinks: link ? { googleExplore: link } : undefined,
    departureTime: "",
    returnTime: "",
    direct: dest.number_of_stops === 0,
    stops: typeof dest.number_of_stops === "number" ? dest.number_of_stops : undefined,
    flightDurationMinutes: typeof dest.flight_duration === "number" && dest.flight_duration > 0 ? dest.flight_duration : undefined,
    weekendFit: nights <= 3 ? 85 : 60,
    destinationValue: 70,
    reliability: 70,
    segments: [],
    outboundSegments: [],
    inboundSegments: [],
    passengers: 1,
    isReturn: true,
    weatherConfidence: "unknown",
    sourceDataAt: serpTimestampToIso(ctx.processedAt),
    warnings: ["Orientační cena z Google Travel Explore. Časy a čísla letů zatím neznáme."],
  };
}

/**
 * Explore returns several "destinations" served by one airport (Naples and
 * Amalfi → NAP, Miami and Fort Lauderdale → MIA). Keep one entry per airport +
 * dates, preferring the city itself. Implausible items (departing too soon,
 * absurd prices) are dropped first — see `exploreSanity.ts`.
 */
export function exploreToItineraries(
  body: ExploreResponse,
  origin: OriginAirport,
  ctx: { currency: string; maxResults: number; sanity?: ExploreSanityOptions },
): ItineraryOption[] {
  const plausible = filterImplausibleExplore(body.destinations ?? [], ctx.sanity).kept;
  const sorted = [...plausible].sort((a, b) => Number(Boolean(a.destination_airport?.location)) - Number(Boolean(b.destination_airport?.location)));
  const seen = new Set<string>();
  const out: ItineraryOption[] = [];
  for (const dest of sorted) {
    const trip = exploreDestinationToItinerary(dest, origin, { currency: ctx.currency, processedAt: body.search_metadata?.processed_at });
    if (!trip) continue;
    const key = `${trip.destinationAirportCode}|${trip.dates.depart}|${trip.dates.return}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trip);
  }
  return out.sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0)).slice(0, ctx.maxResults);
}

// ── Google Flights ───────────────────────────────────────────────────────────

export function toSegments(raw: FlightSegmentRaw[] | undefined): FlightSegment[] {
  return (raw ?? []).flatMap((s) => {
    const dep = serpLocalTime(s.departure_airport?.time);
    const arr = serpLocalTime(s.arrival_airport?.time);
    if (!s.departure_airport?.id || !s.arrival_airport?.id || !dep || !arr) return [];
    return [
      {
        origin: s.departure_airport.id,
        destination: s.arrival_airport.id,
        departureDateTime: dep,
        arrivalDateTime: arr,
        carrierName: s.airline,
        flightNumber: s.flight_number,
        durationMinutes: s.duration,
      },
    ];
  });
}

function airlineOf(segments: FlightSegment[]): string {
  const names = [...new Set(segments.map((s) => s.carrierName).filter(Boolean))] as string[];
  return names.join(" + ") || "Letecká společnost";
}

export type FlightsContext = {
  currency: string;
  outboundDate: string;
  returnDate: string;
  adults: number;
  googleFlightsUrl?: string;
  processedAt?: string;
};

/**
 * One Google Flights option → itinerary. With `returnOption` the trip is
 * complete; without it only the outbound leg is known (the price is still
 * Google's round-trip price for that outbound choice).
 */
export function flightOptionToItinerary(outbound: FlightOptionRaw, ctx: FlightsContext, returnOption?: FlightOptionRaw): ItineraryOption | undefined {
  const out = toSegments(outbound.flights);
  if (out.length === 0) return undefined;
  const back = returnOption ? toSegments(returnOption.flights) : [];
  const price = returnOption?.price ?? outbound.price;
  if (typeof price !== "number" || price <= 0) return undefined;

  const origin = out[0].origin as OriginAirport;
  const destination = out[out.length - 1].destination;
  const profile = getDestinationProfile(destination);
  const complete = back.length > 0;
  const perPerson = Math.round(price / Math.max(1, ctx.adults));
  const layoverMinutes = (outbound.layovers ?? []).reduce((sum, l) => sum + (l.duration ?? 0), 0) + (returnOption?.layovers ?? []).reduce((sum, l) => sum + (l.duration ?? 0), 0);
  const googleFlights = isPublicGoogleLink(ctx.googleFlightsUrl) ? ctx.googleFlightsUrl : undefined;
  const search: GoogleFlightsSearch = { tripType: "round-trip", origin, destination, departDate: ctx.outboundDate, returnDate: ctx.returnDate, adults: ctx.adults };
  const numbers = [...out, ...back].map((s) => (s.flightNumber ?? "").replace(/\s+/g, "")).join("-");
  const mode = modeFor(profile.categories);

  return {
    id: `serpapi-flights-${origin}-${destination}-${ctx.outboundDate}-${ctx.returnDate}-${numbers}`,
    provider: "serpapi-flights",
    source: "Google Flights",
    availabilityStatus: "indicative",
    priceStatus: "live",
    sourceConfidence: "cached",
    completeness: complete ? "complete" : "outbound-only",
    linkType: "search",
    linkNote: "Cena z vyhledávání Google Flights v čase dotazu. Dostupnost a finální cenu ověř u aerolinky.",
    availabilityNote: complete
      ? "Aktuální cena z Google Flights pro tuto kombinaci letů — nejde o potvrzení aerolinky."
      : "Známe let tam a cenu zpáteční letenky; konkrétní zpáteční let upřesníme v detailu.",
    origin,
    destinationAirportCode: destination,
    destination: profile.city,
    country: profile.country,
    destinationType: mode,
    destinationMode: mode,
    dates: { depart: ctx.outboundDate, return: ctx.returnDate },
    month: Number(ctx.outboundDate.slice(5, 7)),
    nights: nightsBetween(ctx.outboundDate, ctx.returnDate),
    totalPrice: perPerson,
    currency: ctx.currency,
    originalPrice: providerPrice(price, ctx.currency, ctx.adults),
    passengers: ctx.adults,
    airline: airlineOf(complete ? [...out, ...back] : out),
    // Google's own link pins the selected flights; kept (in Czech) when it matches this trip.
    sourceUrl: adaptGoogleFlightsUrl(googleFlights, search) ?? buildGoogleFlightsUrl(search),
    deepLink: googleFlights,
    publicLinks: googleFlights ? { googleFlights } : undefined,
    departureTime: out[0].departureDateTime.slice(11, 16),
    returnTime: back[0]?.departureDateTime.slice(11, 16) ?? "",
    direct: out.length === 1 && (!complete || back.length === 1),
    layoverHours: layoverMinutes > 0 ? Math.round((layoverMinutes / 60) * 10) / 10 : undefined,
    weekendFit: 70,
    destinationValue: 70,
    reliability: 80,
    segments: [...out, ...back],
    outboundSegments: out,
    inboundSegments: back,
    isReturn: true,
    weatherConfidence: "unknown",
    sourceDataAt: serpTimestampToIso(ctx.processedAt),
    warnings: complete ? [] : ["Zpáteční let zatím není vybraný — cena je zpáteční cena Google Flights pro tento let tam."],
  };
}

export function flightOptions(body: FlightsResponse): FlightOptionRaw[] {
  return [...(body.best_flights ?? []), ...(body.other_flights ?? [])].filter((o) => typeof o.price === "number").sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
}

// ── Booking options ──────────────────────────────────────────────────────────

export type BookingChoice = {
  bookWith: string;
  isAirline: boolean;
  price?: number;
  /** Google redirect endpoint — the browser POSTs `fields` to it (as Google Flights does). */
  url: string;
  method: "POST" | "GET";
  fields: Array<[string, string]>;
  separateTickets: boolean;
};

export function parseBookingOptions(body: BookingResponse): BookingChoice[] {
  const out: BookingChoice[] = [];
  for (const option of body.booking_options ?? []) {
    const choice = option.together ?? option.departing;
    const request = choice?.booking_request;
    if (!choice?.book_with || !request?.url) continue;
    try {
      const url = new URL(request.url);
      if (url.protocol !== "https:" || url.hostname !== "www.google.com" || !url.pathname.startsWith("/travel/clk")) continue;
    } catch {
      continue;
    }
    out.push({
      bookWith: choice.book_with,
      isAirline: choice.airline === true,
      price: choice.price,
      url: request.url,
      method: request.post_data ? "POST" : "GET",
      fields: request.post_data ? [...new URLSearchParams(request.post_data).entries()] : [],
      separateTickets: option.separate_tickets === true,
    });
  }
  return out.sort((a, b) => Number(b.isAirline) - Number(a.isAirline) || (a.price ?? Infinity) - (b.price ?? Infinity));
}
