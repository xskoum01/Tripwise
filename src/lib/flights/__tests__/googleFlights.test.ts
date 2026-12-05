import { describe, expect, it } from "vitest";
import { buildComparisonLinks } from "../comparisonLinks";
import { googleFlightsOneWayUrl, googleFlightsRoundTripUrl } from "../flightLink";
import {
  adaptGoogleFlightsUrl,
  buildGoogleFlightsUrl,
  decodeGoogleFlightsTfs,
  encodeGoogleFlightsTfs,
  googleFlightsPassengers,
  isGoogleFlightsUrl,
  localiseGoogleFlightsUrl,
  type GoogleFlightsSearch,
} from "../googleFlights";
import { decodeFields, fromBase64Url, ProtoWriter, toBase64Url } from "../protobufWire";
import type { CatalogueOffer } from "@/lib/discovery/types";

const HOME = "https://www.google.com/travel/flights?hl=cs&curr=CZK";

// The task's reference trip. Both values were opened in a real browser on
// 2026-12-05: Google Flights showed Vídeň VIE → Ko Samui USM, 28. 3. (– 12. 4.),
// 2 pasažéři, Zpáteční / Jednosměrná, prices in Kč for 2 persons.
const VIE_USM_ROUND_TRIP: GoogleFlightsSearch = { tripType: "round-trip", origin: "VIE", destination: "USM", departDate: "2027-03-28", returnDate: "2027-04-12", adults: 2 };
const VIE_USM_ROUND_TRIP_TFS = "CBwQAhoeEgoyMDI3LTAzLTI4agcIARIDVklFcgcIARIDVVNNGh4SCjIwMjctMDQtMTJqBwgBEgNVU01yBwgBEgNWSUVAAUABSAFwAZgBAQ";
const VIE_USM_ONE_WAY: GoogleFlightsSearch = { tripType: "one-way", origin: "VIE", destination: "USM", departDate: "2027-03-28", adults: 2 };
const VIE_USM_ONE_WAY_TFS = "CBwQAhoeEgoyMDI3LTAzLTI4agcIARIDVklFcgcIARIDVVNNQAFAAUgBcAGYAQI";

function tfsOf(url: string) {
  const tfs = new URL(url).searchParams.get("tfs");
  return tfs ? decodeGoogleFlightsTfs(tfs) : undefined;
}

describe("protobuf wire helpers", () => {
  it("round-trips base64url of every padding length", () => {
    for (let length = 0; length <= 7; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 97 + 251) % 256);
      const text = toBase64Url(bytes);
      expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(text).toBe(Buffer.from(bytes).toString("base64url"));
      expect(fromBase64Url(text)).toEqual(bytes);
    }
  });

  it("rejects text that is not base64", () => {
    expect(fromBase64Url("not valid!")).toBeUndefined();
    expect(fromBase64Url("A")).toBeUndefined();
  });

  it("writes multi-byte varints and reads them back", () => {
    const bytes = new ProtoWriter().varint(19, 300).string(2, "Ko Samui").finish();
    expect(decodeFields(bytes)).toEqual([
      { field: 19, wireType: 0, value: 300 },
      { field: 2, wireType: 2, bytes: new TextEncoder().encode("Ko Samui") },
    ]);
  });

  it("refuses truncated or unsupported input instead of guessing", () => {
    expect(() => decodeFields(Uint8Array.from([0x1a, 0x05, 0x01]))).toThrow();
    expect(() => decodeFields(Uint8Array.from([0x80]))).toThrow();
    expect(() => decodeFields(Uint8Array.from([0x0d, 0, 0, 0, 0]))).toThrow(); // fixed32
  });
});

describe("Google Flights tfs encoding", () => {
  it("matches the tfs Google itself generated, byte for byte", () => {
    // From recorded SerpApi responses (search_metadata.google_flights_url).
    expect(encodeGoogleFlightsTfs({ tripType: "round-trip", origin: "PRG", destination: "NAP", departDate: "2027-01-29", returnDate: "2027-01-31", adults: 1 })).toBe(
      "CBwQAhoeEgoyMDI3LTAxLTI5agcIARIDUFJHcgcIARIDTkFQGh4SCjIwMjctMDEtMzFqBwgBEgNOQVByBwgBEgNQUkdAAUgBcAGYAQE",
    );
    expect(encodeGoogleFlightsTfs({ tripType: "one-way", origin: "STN", destination: "PRG", departDate: "2027-01-30", adults: 1 })).toBe(
      "CBwQAhoeEgoyMDI3LTAxLTMwagcIARIDU1ROcgcIARIDUFJHQAFIAXABmAEC",
    );
  });

  it("encodes the browser-verified VIE → USM searches", () => {
    expect(encodeGoogleFlightsTfs(VIE_USM_ROUND_TRIP)).toBe(VIE_USM_ROUND_TRIP_TFS);
    expect(encodeGoogleFlightsTfs(VIE_USM_ONE_WAY)).toBe(VIE_USM_ONE_WAY_TFS);
  });

  it("decodes what it encodes", () => {
    expect(decodeGoogleFlightsTfs(VIE_USM_ROUND_TRIP_TFS)).toEqual({
      tripType: "round-trip",
      legs: [
        { date: "2027-03-28", from: "VIE", to: "USM" },
        { date: "2027-04-12", from: "USM", to: "VIE" },
      ],
      adults: 2,
    });
    expect(decodeGoogleFlightsTfs(VIE_USM_ONE_WAY_TFS)).toEqual({ tripType: "one-way", legs: [{ date: "2027-03-28", from: "VIE", to: "USM" }], adults: 2 });
  });

  it("does not understand garbage", () => {
    expect(decodeGoogleFlightsTfs("")).toBeUndefined();
    expect(decodeGoogleFlightsTfs("ZZZZnotvalid")).toBeUndefined();
    expect(decodeGoogleFlightsTfs("CBwQAg")).toBeUndefined(); // header only, no legs
  });

  it("keeps the passenger count within what Google accepts", () => {
    expect(googleFlightsPassengers(0)).toBe(1);
    expect(googleFlightsPassengers(-3)).toBe(1);
    expect(googleFlightsPassengers(Number.NaN)).toBe(1);
    expect(googleFlightsPassengers(2.6)).toBe(3);
    expect(googleFlightsPassengers(12)).toBe(9);
    expect(tfsOf(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, adults: 12 }))?.adults).toBe(9);
  });
});

describe("buildGoogleFlightsUrl", () => {
  it("builds the reference round trip with tfs, a passenger-free q fallback, Czech UI and CZK", () => {
    const url = new URL(buildGoogleFlightsUrl(VIE_USM_ROUND_TRIP));
    expect(url.origin + url.pathname).toBe("https://www.google.com/travel/flights/search");
    expect(url.searchParams.get("tfs")).toBe(VIE_USM_ROUND_TRIP_TFS);
    expect(url.searchParams.get("q")).toBe("Flights from VIE to USM on 2027-03-28 through 2027-04-12");
    expect(url.searchParams.get("hl")).toBe("cs");
    expect(url.searchParams.get("curr")).toBe("CZK");
  });

  it("builds the reference one-way search", () => {
    const url = new URL(buildGoogleFlightsUrl(VIE_USM_ONE_WAY));
    expect(url.searchParams.get("tfs")).toBe(VIE_USM_ONE_WAY_TFS);
    expect(url.searchParams.get("q")).toBe("One way flights from VIE to USM on 2027-03-28");
    expect(url.searchParams.get("hl")).toBe("cs");
    expect(url.searchParams.get("curr")).toBe("CZK");
  });

  it("never puts the passenger count into q — it breaks Google's parser", () => {
    for (const adults of [1, 2, 9]) expect(new URL(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, adults })).searchParams.get("q")).not.toMatch(/adult|for \d/);
  });

  it("accepts lower-case airport codes", () => {
    expect(new URL(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, origin: "vie", destination: " usm " })).searchParams.get("tfs")).toBe(VIE_USM_ROUND_TRIP_TFS);
  });

  it("opens the plain Google Flights page rather than a wrong search", () => {
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, origin: "Vídeň" })).toBe(HOME);
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, destination: "VIE" })).toBe(HOME);
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, departDate: "2027-02-30" })).toBe(HOME);
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, departDate: "28.3.2027" })).toBe(HOME);
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, returnDate: "2027-03-27" })).toBe(HOME);
    expect(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, returnDate: "" })).toBe(HOME);
  });

  it("allows a same-day return", () => {
    expect(tfsOf(buildGoogleFlightsUrl({ ...VIE_USM_ROUND_TRIP, returnDate: "2027-03-28" }))?.legs[1].date).toBe("2027-03-28");
  });
});

describe("provider-generated Google Flights links", () => {
  // SerpApi google_flights_url: outbound FR 721 pinned, English UI, one adult.
  const EXACT_TFS = "CBwQAho_EgoyMDI3LTAyLTE4Ih8KA1ZJRRIKMjAyNy0wMi0xOBoDUEZPKgJGUjIDNzIxagcIARIDVklFcgcIARIDUEZPGh4SCjIwMjctMDItMjJqBwgBEgNQRk9yBwgBEgNWSUVAAUgBcAGYAQE";
  const EXACT = `https://www.google.com/travel/flights?hl=en&gl=cz&curr=CZK&tfs=${EXACT_TFS}&tfu=EgIIAQ`;
  const search: GoogleFlightsSearch = { tripType: "round-trip", origin: "VIE", destination: "PFO", departDate: "2027-02-18", returnDate: "2027-02-22", adults: 1 };

  it("keeps a matching link, in Czech, unchanged otherwise", () => {
    const url = new URL(adaptGoogleFlightsUrl(EXACT, search)!);
    expect(url.pathname).toBe("/travel/flights");
    expect(url.searchParams.get("tfs")).toBe(EXACT_TFS);
    expect(url.searchParams.get("hl")).toBe("cs");
    expect(url.searchParams.get("gl")).toBe("cz");
    expect(url.searchParams.get("curr")).toBe("CZK");
    expect(url.searchParams.get("tfu")).toBe("EgIIAQ");
  });

  it("sets the chosen passenger count and keeps the pinned flight (browser-verified: 2 pasažéři, ceny za 2 osoby)", () => {
    const tfs = new URL(adaptGoogleFlightsUrl(EXACT, { ...search, adults: 2 })!).searchParams.get("tfs")!;
    expect(tfs).toBe("CBwQAho_EgoyMDI3LTAyLTE4Ih8KA1ZJRRIKMjAyNy0wMi0xOBoDUEZPKgJGUjIDNzIxagcIARIDVklFcgcIARIDUEZPGh4SCjIwMjctMDItMjJqBwgBEgNQRk9yBwgBEgNWSUVAAUABSAFwAZgBAQ");
    expect(decodeGoogleFlightsTfs(tfs)?.adults).toBe(2);
  });

  it("refuses a link for another trip", () => {
    expect(adaptGoogleFlightsUrl(EXACT, { ...search, origin: "PRG" })).toBeUndefined();
    expect(adaptGoogleFlightsUrl(EXACT, { ...search, destination: "LCA" })).toBeUndefined();
    expect(adaptGoogleFlightsUrl(EXACT, { ...search, departDate: "2027-02-17" })).toBeUndefined();
    expect(adaptGoogleFlightsUrl(EXACT, { ...search, returnDate: "2027-02-23" })).toBeUndefined();
    expect(adaptGoogleFlightsUrl(EXACT, { tripType: "one-way", origin: "VIE", destination: "PFO", departDate: "2027-02-18", adults: 1 })).toBeUndefined();
  });

  it("refuses links it cannot read", () => {
    expect(adaptGoogleFlightsUrl(undefined, search)).toBeUndefined();
    expect(adaptGoogleFlightsUrl("https://www.google.com/travel/flights?hl=en&tfs=EXACT", search)).toBeUndefined();
    expect(adaptGoogleFlightsUrl("https://www.google.com/travel/flights?q=Flights", search)).toBeUndefined();
    expect(adaptGoogleFlightsUrl(`https://evil.example/travel/flights?tfs=${EXACT_TFS}`, search)).toBeUndefined();
    expect(adaptGoogleFlightsUrl(`http://www.google.com/travel/flights?tfs=${EXACT_TFS}`, search)).toBeUndefined();
  });

  it("recognises and localises Google Travel links only", () => {
    expect(isGoogleFlightsUrl("https://www.google.cz/travel/explore?tfs=x")).toBe(true);
    expect(isGoogleFlightsUrl("https://www.google.com/search?q=flights")).toBe(false);
    expect(isGoogleFlightsUrl("https://www.ryanair.com/travel/x")).toBe(false);
    expect(isGoogleFlightsUrl("not a url")).toBe(false);
    expect(new URL(localiseGoogleFlightsUrl("https://www.google.com/travel/explore?hl=en&curr=EUR&tfs=x")).searchParams.toString()).toBe("hl=cs&curr=CZK&tfs=x");
    expect(localiseGoogleFlightsUrl("https://www.booking.com/searchresults.html?lang=en")).toBe("https://www.booking.com/searchresults.html?lang=en");
  });
});

describe("Google Flights call sites", () => {
  const offer = (patch: Partial<CatalogueOffer> = {}) =>
    ({
      origin: "VIE",
      destinationCode: "USM",
      departDate: "2027-03-28",
      returnDate: "2027-04-12",
      source: { provider: "serpapi-explore", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "cached", linkType: "search", warnings: [] },
      ...patch,
    }) as CatalogueOffer;

  it("trip detail: the round-trip link follows passengers, date and departure airport", () => {
    expect(new URL(googleFlightsRoundTripUrl(offer(), 2)).searchParams.get("tfs")).toBe(VIE_USM_ROUND_TRIP_TFS);
    expect(tfsOf(googleFlightsRoundTripUrl(offer(), 3))?.adults).toBe(3);
    expect(tfsOf(googleFlightsRoundTripUrl(offer({ departDate: "2027-03-29", returnDate: "2027-04-10" }), 2))?.legs).toEqual([
      { date: "2027-03-29", from: "VIE", to: "USM" },
      { date: "2027-04-10", from: "USM", to: "VIE" },
    ]);
    expect(tfsOf(googleFlightsRoundTripUrl(offer({ origin: "PRG" }), 2))?.legs.map((l) => `${l.from}-${l.to}`)).toEqual(["PRG-USM", "USM-PRG"]);
  });

  it("one-way directions and Eurotrip legs use the same builder", () => {
    expect(googleFlightsOneWayUrl("VIE", "USM", "2027-03-28", 2)).toBe(buildGoogleFlightsUrl(VIE_USM_ONE_WAY));
  });

  it("'Porovnat cenu jinde' uses the same builder, with the passenger count", () => {
    const links = buildComparisonLinks({ origin: "VIE", destination: "USM", departDate: "2027-03-28", returnDate: "2027-04-12", adults: 2 });
    const google = links.find((l) => l.name === "Google Flights")!;
    expect(google.url).toBe(buildGoogleFlightsUrl(VIE_USM_ROUND_TRIP));
    // Other comparison sites are untouched.
    expect(links.map((l) => l.name)).toEqual(["Google Flights", "Skyscanner", "Kiwi.com", "Pelikán"]);
    expect(links.find((l) => l.name === "Kiwi.com")!.url).toContain("adults=2");
  });
});
