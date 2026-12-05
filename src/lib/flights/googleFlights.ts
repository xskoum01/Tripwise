import { decodeFields, decodeString, fromBase64Url, ProtoWriter, toBase64Url, type WireField } from "./protobufWire";

/**
 * The one place that builds Google Flights links.
 *
 * Google Flights has no documented deep-link API. Two undocumented inputs exist:
 *
 *   q=   natural-language query ("Flights from VIE to USM on … through …").
 *        Checked in a browser on 2026-12-05: it fills route and dates only when
 *        the phrase parses — adding "for 2 adults" breaks parsing completely
 *        (empty search form) and the passenger count is never applied.
 *   tfs= base64url protobuf, the same structure Google itself puts into its
 *        search URLs (and SerpApi returns as google_flights_url). It fills
 *        route, dates, passenger count and trip type reliably.
 *
 * So links carry `tfs` and, as a safety net, a passenger-free `q`: when Google
 * cannot read `tfs` (format change), it falls back to `q` and still shows the
 * route and dates (verified with a corrupted `tfs`). Inputs we cannot encode
 * safely never produce a guessed link — they get the plain Google Flights page.
 * Every link opens in Czech with prices in CZK.
 */

export const GOOGLE_FLIGHTS_HOME = "https://www.google.com/travel/flights";
const GOOGLE_FLIGHTS_SEARCH = `${GOOGLE_FLIGHTS_HOME}/search`;
const LOCALE = { hl: "cs", curr: "CZK" } as const;
/** Google Flights accepts at most 9 passengers. */
export const GOOGLE_FLIGHTS_MAX_PASSENGERS = 9;

export type GoogleFlightsTripType = "round-trip" | "one-way";

export type GoogleFlightsSearch = {
  origin: string; // IATA airport code
  destination: string; // IATA airport code
  departDate: string; // YYYY-MM-DD
  adults: number;
} & ({ tripType: "round-trip"; returnDate: string } | { tripType: "one-way" });

type Leg = { date: string; from: string; to: string };

/** What a `tfs` value says about the search (only the parts Tripwise sets). */
export type DecodedGoogleFlightsTfs = { tripType?: GoogleFlightsTripType; legs: Leg[]; adults: number };

// ── tfs schema (reverse-engineered, mirrors Google's own URLs byte for byte) ──
const TFS = { header: 1, headerVersion: 2, leg: 3, passenger: 8, seat: 9, unknown14: 14, tripType: 19 } as const;
const TFS_HEADER = { header: 28, headerVersion: 2, unknown14: 1 } as const;
const LEG = { date: 2, from: 13, to: 14 } as const;
const AIRPORT = { kind: 1, code: 2 } as const;
const AIRPORT_KIND_IATA = 1;
const PASSENGER_ADULT = 1;
const SEAT_ECONOMY = 1;
const TRIP_TYPE_CODE: Record<GoogleFlightsTripType, number> = { "round-trip": 1, "one-way": 2 };

const IATA = /^[A-Z]{3}$/;

function isIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/** 1–9 whole passengers; anything unusable counts as one. */
export function googleFlightsPassengers(adults: number): number {
  if (!Number.isFinite(adults)) return 1;
  return Math.min(GOOGLE_FLIGHTS_MAX_PASSENGERS, Math.max(1, Math.round(adults)));
}

/** The search with upper-case codes and a valid passenger count, or undefined when it cannot be encoded safely. */
function normalise(search: GoogleFlightsSearch): GoogleFlightsSearch | undefined {
  const origin = search.origin?.trim().toUpperCase() ?? "";
  const destination = search.destination?.trim().toUpperCase() ?? "";
  if (!IATA.test(origin) || !IATA.test(destination) || origin === destination) return undefined;
  if (!isIsoDate(search.departDate)) return undefined;
  const adults = googleFlightsPassengers(search.adults);
  if (search.tripType === "one-way") return { tripType: "one-way", origin, destination, departDate: search.departDate, adults };
  if (!isIsoDate(search.returnDate) || search.returnDate < search.departDate) return undefined;
  return { tripType: "round-trip", origin, destination, departDate: search.departDate, returnDate: search.returnDate, adults };
}

function legsOf(search: GoogleFlightsSearch): Leg[] {
  const outbound = { date: search.departDate, from: search.origin, to: search.destination };
  return search.tripType === "round-trip" ? [outbound, { date: search.returnDate, from: search.destination, to: search.origin }] : [outbound];
}

function writeAirport(writer: ProtoWriter, field: number, code: string) {
  writer.message(field, (a) => a.varint(AIRPORT.kind, AIRPORT_KIND_IATA).string(AIRPORT.code, code));
}

function writePassengers(writer: ProtoWriter, adults: number) {
  for (let i = 0; i < adults; i++) writer.varint(TFS.passenger, PASSENGER_ADULT);
}

/** `tfs` for a search, or undefined when the search is not valid. */
export function encodeGoogleFlightsTfs(input: GoogleFlightsSearch): string | undefined {
  const search = normalise(input);
  if (!search) return undefined;
  const writer = new ProtoWriter().varint(TFS.header, TFS_HEADER.header).varint(TFS.headerVersion, TFS_HEADER.headerVersion);
  for (const leg of legsOf(search)) {
    writer.message(TFS.leg, (l) => {
      l.string(LEG.date, leg.date);
      writeAirport(l, LEG.from, leg.from);
      writeAirport(l, LEG.to, leg.to);
    });
  }
  writePassengers(writer, search.adults);
  writer.varint(TFS.seat, SEAT_ECONOMY).varint(TFS.unknown14, TFS_HEADER.unknown14).varint(TFS.tripType, TRIP_TYPE_CODE[search.tripType]);
  return toBase64Url(writer.finish());
}

function decodeAirport(fields: WireField[], field: number): string | undefined {
  const airports = fields.filter((f) => f.field === field);
  // A leg with several or non-airport places (city, region) is not a plain A → B leg.
  if (airports.length !== 1 || airports[0].wireType !== 2) return undefined;
  const inner = decodeFields(airports[0].bytes);
  const kind = inner.find((f) => f.field === AIRPORT.kind);
  const code = inner.find((f) => f.field === AIRPORT.code);
  if (kind?.wireType !== 0 || kind.value !== AIRPORT_KIND_IATA || code?.wireType !== 2) return undefined;
  return decodeString(code.bytes);
}

function decodeLeg(bytes: Uint8Array): Leg | undefined {
  const fields = decodeFields(bytes);
  const date = fields.find((f) => f.field === LEG.date);
  const from = decodeAirport(fields, LEG.from);
  const to = decodeAirport(fields, LEG.to);
  if (date?.wireType !== 2 || !from || !to) return undefined;
  return { date: decodeString(date.bytes), from, to };
}

function decodeTfsFields(tfs: string): WireField[] | undefined {
  const bytes = fromBase64Url(tfs);
  if (!bytes || bytes.length === 0) return undefined;
  try {
    return decodeFields(bytes);
  } catch {
    return undefined;
  }
}

/** Reads a `tfs` value; undefined when it is not one Tripwise understands. */
export function decodeGoogleFlightsTfs(tfs: string): DecodedGoogleFlightsTfs | undefined {
  const fields = decodeTfsFields(tfs);
  if (!fields) return undefined;
  try {
    const legs: Leg[] = [];
    for (const f of fields) {
      if (f.field !== TFS.leg) continue;
      if (f.wireType !== 2) return undefined;
      const leg = decodeLeg(f.bytes);
      if (!leg) return undefined;
      legs.push(leg);
    }
    if (legs.length === 0) return undefined;
    const trip = fields.find((f) => f.field === TFS.tripType);
    const tripType = trip?.wireType === 0 ? (Object.keys(TRIP_TYPE_CODE) as GoogleFlightsTripType[]).find((t) => TRIP_TYPE_CODE[t] === trip.value) : undefined;
    const adults = fields.filter((f) => f.field === TFS.passenger && f.wireType === 0 && f.value === PASSENGER_ADULT).length;
    return { tripType, legs, adults };
  } catch {
    return undefined;
  }
}

/** The passenger-free natural-language fallback (Google ignores `q` whenever it can read `tfs`). */
function fallbackQuery(search: GoogleFlightsSearch): string {
  return search.tripType === "round-trip"
    ? `Flights from ${search.origin} to ${search.destination} on ${search.departDate} through ${search.returnDate}`
    : `One way flights from ${search.origin} to ${search.destination} on ${search.departDate}`;
}

function homeUrl(): string {
  return `${GOOGLE_FLIGHTS_HOME}?${new URLSearchParams(LOCALE).toString()}`;
}

/**
 * Google Flights search pre-filled with route, dates, passengers and trip type
 * (Czech, CZK). Invalid input opens the plain Google Flights page instead of a
 * wrong search.
 */
export function buildGoogleFlightsUrl(input: GoogleFlightsSearch): string {
  const search = normalise(input);
  const tfs = search && encodeGoogleFlightsTfs(search);
  if (!search || !tfs) return homeUrl();
  return `${GOOGLE_FLIGHTS_SEARCH}?${new URLSearchParams({ tfs, q: fallbackQuery(search), ...LOCALE }).toString()}`;
}

/** An https link to Google Flights / Google Travel (www.google.<tld>/travel/…). */
export function isGoogleFlightsUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol, hostname, pathname } = new URL(url);
    return protocol === "https:" && /(^|\.)google\.[a-z.]+$/.test(hostname) && pathname.startsWith("/travel/");
  } catch {
    return false;
  }
}

/** The same Google Travel link in Czech with prices in CZK; other links unchanged. */
export function localiseGoogleFlightsUrl(url: string): string {
  if (!isGoogleFlightsUrl(url)) return url;
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(LOCALE)) parsed.searchParams.set(key, value);
  return parsed.toString();
}

function sameLegs(a: Leg[], b: Leg[]): boolean {
  return a.length === b.length && a.every((leg, i) => leg.date === b[i].date && leg.from === b[i].from && leg.to === b[i].to);
}

/**
 * A provider-generated Google Flights link (e.g. SerpApi's, which pins the
 * selected flights), kept only when its `tfs` is exactly this search: same
 * route, dates and trip type. The passenger count is set to the one the user
 * chose and the link is localised. Undefined when the link cannot be trusted
 * for this search — the caller then builds a fresh one.
 */
export function adaptGoogleFlightsUrl(url: string | undefined, input: GoogleFlightsSearch): string | undefined {
  if (!url || !isGoogleFlightsUrl(url)) return undefined;
  const search = normalise(input);
  if (!search) return undefined;
  const parsed = new URL(url);
  const tfs = parsed.searchParams.get("tfs");
  if (!tfs) return undefined;
  const decoded = decodeGoogleFlightsTfs(tfs);
  if (!decoded || decoded.tripType !== search.tripType || !sameLegs(decoded.legs, legsOf(search))) return undefined;

  const fields = decodeTfsFields(tfs);
  if (!fields || !fields.some((f) => f.field === TFS.passenger)) return undefined;
  const writer = new ProtoWriter();
  let passengersWritten = false;
  for (const field of fields) {
    if (field.field !== TFS.passenger) {
      writer.raw(field);
    } else if (!passengersWritten) {
      writePassengers(writer, search.adults);
      passengersWritten = true;
    }
  }
  parsed.searchParams.set("tfs", toBase64Url(writer.finish()));
  return localiseGoogleFlightsUrl(parsed.toString());
}
