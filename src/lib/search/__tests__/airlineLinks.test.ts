import { describe, expect, it } from "vitest";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { buildFlightFallback, resolveFlightLink } from "@/lib/flights/flightLink";
import { AIRLINE_LINK_VALIDATION, isVerifiedSearchFormat } from "../airlineLinkValidation";
import { buildAirlineOneWayLink, buildAirlineVerificationLink } from "../airlineLinks";
import { AIRLINES } from "../airlines";

const trip = { origin: "VIE", destination: "BKK", departDate: "2027-05-03", returnDate: "2027-05-16", adults: 2, currency: "CZK" };

function priceOnlyOffer(airline: string, patch: Partial<CatalogueOffer> = {}): CatalogueOffer {
  return {
    id: "vie-bkk",
    origin: "VIE",
    destinationCode: "BKK",
    city: "Bangkok",
    country: "Thajsko",
    departDate: "2027-05-03",
    returnDate: "2027-05-16",
    flight: { airline, direct: false, outbound: [], inbound: [], departureTime: "", returnTime: "", completeness: "price-only" },
    source: { provider: "serpapi-explore", sourceName: "Google Flights", availabilityStatus: "indicative", priceStatus: "cached", url: "https://www.google.com/travel/explore", linkType: "search", warnings: [] },
    ...patch,
  } as CatalogueOffer;
}

describe("airline search links", () => {
  it("Condor opens its current result page (the old flight-search.jsp returns 404)", () => {
    const link = buildAirlineVerificationLink({ airlineId: "condor", carrierName: "Condor", ...trip });
    expect(link.linkKind).toBe("search");
    // Opened by hand on 2026-12-05: Vienna ⇄ Bangkok, 3 May / 16 May 2027, "Adults x 2".
    expect(link.url).toBe("https://www.condor.com/tca/en/flight/search?action=search&origin=VIE&destination=BKK&outboundDate=2027-05-03&inboundDate=2027-05-16&adults=2");
    expect(link.url).not.toContain("flight-search.jsp");
  });

  it("never shows a URL format nobody has verified by hand — those airlines get their homepage", () => {
    for (const airline of AIRLINES) {
      const link = buildAirlineVerificationLink({ airlineId: airline.id, carrierName: airline.name, ...trip });
      if (isVerifiedSearchFormat(airline.id)) {
        expect(link.linkKind, airline.id).toBe("search");
      } else {
        expect(link, airline.id).toMatchObject({ linkKind: "homepage", url: airline.websiteUrl });
      }
    }
  });

  it("only hand-checked formats are marked as verified, each with the date of the check", () => {
    const verified = Object.entries(AIRLINE_LINK_VALIDATION).filter(([, v]) => v.validationStatus === "manual-ok");
    expect(verified.map(([id]) => id).sort()).toEqual(["condor", "ryanair", "wizz"]);
    for (const [, v] of verified) expect(v.lastValidatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("one-way links follow the same rule", () => {
    expect(buildAirlineOneWayLink({ airlineId: "ryanair", origin: "VIE", destination: "BKK", date: "2027-05-03", adults: 2 }).linkKind).toBe("search");
    expect(buildAirlineOneWayLink({ airlineId: "eurowings", origin: "VIE", destination: "BKK", date: "2027-05-03" })).toMatchObject({ linkKind: "homepage", url: "https://www.eurowings.com" });
  });
});

describe("airline links in the trip detail", () => {
  it("a Condor trip opens Condor's search with the chosen passengers", () => {
    const offer = priceOnlyOffer("Condor");
    for (const adults of [1, 3]) {
      const link = resolveFlightLink(offer, adults);
      expect(link.tier).toBe("search");
      expect(link.label).toBe("Vyhledat let u Condor");
      expect(new URL(link.url).searchParams.get("adults")).toBe(String(adults));
      expect(new URL(link.url).pathname).toBe("/tca/en/flight/search");
    }
    expect(buildFlightFallback(offer, 2).airlineLink).toMatchObject({ prefilled: true, label: "Hledat let na webu Condor" });
  });

  it("an airline without a verified format opens its website, never a guessed deep link", () => {
    const offer = priceOnlyOffer("Eurowings");
    expect(resolveFlightLink(offer, 2)).toMatchObject({ tier: "homepage", url: "https://www.eurowings.com" });
    expect(buildFlightFallback(offer, 2).airlineLink).toEqual({ url: "https://www.eurowings.com", label: "Otevřít web Eurowings", prefilled: false });
  });
});
