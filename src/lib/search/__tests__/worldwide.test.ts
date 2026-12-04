import { describe, expect, it } from "vitest";
import { toCzechCountry } from "@/lib/destinations/countries";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { regionOfCountry, regionOfDestination } from "@/lib/destinations/regions";
import { parseDestinations } from "../destinationParser";
import { DEFAULT_DURATION_RULES, durationSuitability, isRecommendedStay, resolveDurationPolicy } from "../durationPolicy";
import { haulOf, isLongHaul, isLongHaulRequest, longHaulConnectionRelief, minPracticalNights } from "../longHaul";
import { parseTravelWish } from "../parseTravelWish";
import { matchesExploreScope } from "../regionScopes";
import { chipsForRequest } from "../requestChips";
import { scoreItinerary } from "../scoring";
import { estimateTripTotalCost } from "../tripCost";
import type { ItineraryOption } from "../types";

describe("region & long-haul routing in the wish parser", () => {
  it.each([
    ["Thajsko v únoru", ["BKK", "HKT"]],
    ["dva týdny na Srí Lance", ["CMB"]],
    ["Maledivy", ["MLE"]],
    ["Bali v březnu", ["DPS"]],
    ["Japonsko na jaře", ["NRT", "HND", "KIX"]],
    ["Mexiko", ["CUN", "MEX"]],
    ["Omán v lednu", ["MCT"]],
    ["Zanzibar", ["ZNZ"]],
    ["týden na Mauriciu", ["MRU"]],
    ["Dubaj na 5 nocí", ["DXB"]],
    ["do New Yorku v dubnu", ["JFK", "EWR"]],
  ])("%s → Google Flights for %j", (wish, codes) => {
    const request = parseTravelWish(wish);
    expect(request.destinationCodes).toEqual(codes);
    expect(request.exploreScope).toBeUndefined();
  });

  it.each([
    ["Asie v březnu", "asia"],
    ["něco exotického", "exotic"],
    ["exotika v zimě", "exotic"],
    ["do Ameriky", "north-america"],
    ["Karibik", "caribbean"],
    ["Blízký východ", "middle-east"],
    ["jihovýchodní Asie", "southeast-asia"],
    ["Indický oceán", "indian-ocean"],
  ])("%s → Explore region scope %s", (wish, scope) => {
    const request = parseTravelWish(wish);
    expect(request.exploreScope).toBe(scope);
    expect(request.destinationCodes).toBeUndefined();
    expect(request.destinationAreaId).toBeUndefined();
  });

  it("keeps European parsing intact", () => {
    expect(parseDestinations("Víkend v Římě").codes).toEqual(["FCO", "CIA"]);
    expect(parseDestinations("týden v Portugalsku").areaLabel).toBe("Portugalsko");
    expect(parseDestinations("asi do Říma").codes).toEqual(["FCO", "CIA"]); // "asi" is not Asia
    expect(parseDestinations("asi někam k moři").scope).toBeUndefined();
    expect(parseDestinations("do Dubrovniku").codes).toEqual(["DBV"]); // not Dubai
    expect(parseTravelWish("Kamkoliv levně").exploreScope).toBeUndefined();
  });

  it("drops the European default flight budget only for long-haul wishes", () => {
    expect(parseTravelWish("Thajsko").maxBudget).toBeUndefined();
    expect(parseTravelWish("Asie").maxBudget).toBeUndefined();
    expect(parseTravelWish("Thajsko do 15000").maxBudget).toBe(15000);
    expect(parseTravelWish("Dubaj").maxBudget).toBe(7000); // the Gulf is not "far": usual defaults
    expect(parseTravelWish("Kamkoliv").maxBudget).toBe(7000);
  });

  it("shows a region chip", () => {
    expect(chipsForRequest(parseTravelWish("Karibik")).find((c) => c.key === "destination")?.label).toBe("Karibik");
  });
});

describe("long-haul duration policy", () => {
  it("long-haul intent: ideal 10–21, acceptable 7–28", () => {
    const thailand = parseTravelWish("Thajsko");
    expect(thailand.durationPolicy?.intent).toBe("longHaul");
    expect(thailand.durationPolicy?.ideal).toEqual([10, 21]);
    expect([thailand.minNights, thailand.maxNights]).toEqual([7, 28]);
    expect(parseTravelWish("Asie").durationPolicy?.intent).toBe("longHaul");
  });

  it("explicit user lengths still win; a weekend stays a weekend", () => {
    const fiveNights = parseTravelWish("Thajsko na 5 nocí");
    expect([fiveNights.minNights, fiveNights.maxNights]).toEqual([5, 5]);
    expect(fiveNights.durationSource).toBe("explicit");
    expect(resolveDurationPolicy({ wish: "víkend", longHaul: true }, { length: { kind: "weekend", extended: false, label: "víkend" } }).intent).toBe("weekend");
  });

  it("the Gulf and Europe keep their usual policies", () => {
    expect(parseTravelWish("Dubaj").durationPolicy?.intent).toBe("anywhere");
    expect(parseTravelWish("Blízký východ").durationPolicy?.intent).toBe("anywhere");
    expect(parseTravelWish("K moři v lednu").durationPolicy?.intent).toBe("beach");
  });

  it("suitability: two weeks ideal, a week acceptable, five nights not recommended", () => {
    const rule = DEFAULT_DURATION_RULES.longHaul;
    expect(durationSuitability({ nights: 14 }, rule)).toBe(1);
    expect(durationSuitability({ nights: 8 }, rule)).toBe(0.6);
    expect(durationSuitability({ nights: 5 }, rule)).toBe(0);
    expect(isRecommendedStay({ nights: 5 }, rule)).toBe(false);
    expect(isRecommendedStay({ nights: 12 }, rule)).toBe(true);
  });
});

describe("long-haul classification", () => {
  it("by distance, region or flight time; European holidays are never long-haul", () => {
    expect(haulOf({ origin: "PRG", destinationCode: "BKK" })).toBe("far");
    expect(haulOf({ origin: "PRG", destinationCode: "DXB" })).toBe("long");
    expect(haulOf({ origin: "PRG", destinationCode: "TFS" })).toBe("short"); // Canaries ~3 700 km, still Europe
    expect(haulOf({ origin: "PRG", destinationCode: "HRG" })).toBe("short");
    expect(haulOf({ origin: "PRG", destinationCode: "BCN" })).toBe("short");
    expect(haulOf({ origin: "PRG", destinationCode: "PEK", country: "Čína" })).toBe("far"); // unknown airport, known country
    expect(haulOf({ origin: "PRG", destinationCode: "RUH", country: "Saúdská Arábie", flightMinutes: 420 })).toBe("long");
    expect(isLongHaul({ origin: "VIE", destinationCode: "XYZ" })).toBe(false);
    expect(minPracticalNights({ origin: "PRG", destinationCode: "BKK" })).toBe(7);
    expect(minPracticalNights({ origin: "PRG", destinationCode: "DXB" })).toBe(4);
    expect(minPracticalNights({ origin: "PRG", destinationCode: "AGP" })).toBeUndefined();
  });

  it("long-haul requests", () => {
    expect(isLongHaulRequest({ origins: ["PRG"], exploreScope: "caribbean" })).toBe(true);
    expect(isLongHaulRequest({ origins: ["PRG"], exploreScope: "middle-east" })).toBe(false);
    expect(isLongHaulRequest({ origins: ["PRG"], destinationCodes: ["DPS"] })).toBe(true);
    expect(isLongHaulRequest({ origins: ["PRG"], destinationCodes: ["FCO", "CIA"] })).toBe(false);
  });

  it("region scopes narrow broad Explore areas", () => {
    expect(matchesExploreScope("caribbean", { code: "CUN", country: "Mexiko" })).toBe(true);
    expect(matchesExploreScope("caribbean", { code: "MEX", country: "Mexiko" })).toBe(false);
    expect(matchesExploreScope("caribbean", { code: "JFK", country: "Spojené státy" })).toBe(false);
    expect(matchesExploreScope("asia", { code: "DXB", country: "Spojené arabské emiráty" })).toBe(true);
    expect(matchesExploreScope("asia", { code: "AYT", country: "Turecko" })).toBe(false);
    expect(matchesExploreScope("europe", { code: "AYT", country: "Turecko" })).toBe(true);
    expect(matchesExploreScope(undefined, { code: "BKK" })).toBe(true);
  });

  it("translates provider country names (hl=en and hl=cs) and keeps unknown destinations usable", () => {
    expect(toCzechCountry("Thailand")).toBe("Thajsko");
    expect(toCzechCountry("United States")).toBe("Spojené státy");
    expect(toCzechCountry("Spojené království")).toBe("Velká Británie");
    expect(regionOfCountry(toCzechCountry("Dominican Republic"))).toBe("caribbean");
    const unknown = getDestinationProfile("CNX", { city: "Čiang Mai", country: "Thailand" });
    expect([unknown.city, unknown.country]).toEqual(["Čiang Mai", "Thajsko"]);
    expect(regionOfDestination("CNX", unknown.country)).toBe("asia");
    expect(getDestinationProfile("DPS").city).toBe("Bali");
  });
});

function trip(overrides: Partial<ItineraryOption>): ItineraryOption {
  return {
    id: "t",
    provider: "serpapi-explore",
    destination: "X",
    destinationAirportCode: "BKK",
    destinationType: "any",
    destinationMode: "any",
    dates: { depart: "2027-02-01", return: "2027-02-15" },
    month: 2,
    nights: 14,
    origin: "PRG",
    totalPrice: 12000,
    priceCzk: 12000,
    currency: "CZK",
    priceStatus: "cached",
    airline: "Test",
    source: "Google Flights",
    sourceUrl: "https://www.google.com/travel/flights",
    linkType: "search",
    availabilityStatus: "indicative",
    segments: [],
    outboundSegments: [],
    inboundSegments: [],
    departureTime: "",
    returnTime: "",
    direct: false,
    stops: 1,
    weekendFit: 60,
    destinationValue: 70,
    reliability: 70,
    ...overrides,
  };
}

describe("long-haul connections and costs (isolated adjustments)", () => {
  const request = parseTravelWish("Kamkoliv");

  it("one connection on a long-haul trip is not penalised like a regional one", () => {
    expect(longHaulConnectionRelief({ origin: "PRG", destinationCode: "BKK", direct: false, stops: 1 })).toEqual({ comfort: 14, risk: 7 });
    expect(longHaulConnectionRelief({ origin: "PRG", destinationCode: "BKK", direct: false, stops: 2 })).toEqual({ comfort: 0, risk: 0 });
    expect(longHaulConnectionRelief({ origin: "PRG", destinationCode: "LIS", direct: false, stops: 1 })).toEqual({ comfort: 0, risk: 0 });
    const bangkok = scoreItinerary(trip({}), request).scoreBreakdown!;
    const lisbon = scoreItinerary(trip({ destinationAirportCode: "LIS" }), request).scoreBreakdown!;
    const lisbonDirect = scoreItinerary(trip({ destinationAirportCode: "LIS", direct: true, stops: 0 }), request).scoreBreakdown!;
    expect(bangkok.comfort).toBeGreaterThan(lisbon.comfort);
    expect(bangkok.risk).toBeGreaterThan(lisbon.risk);
    expect(lisbonDirect.comfort - lisbon.comfort).toBe(20); // European connection: unchanged penalty
  });

  it("estimates accommodation by region for destinations without a cost profile", () => {
    const peking = estimateTripTotalCost(trip({ destinationAirportCode: "PEK", country: "Čína", nights: 10 }));
    expect(peking.accommodationEstimateCzk).toBe(10000);
    expect(peking.notes.join(" ")).toContain("podle regionu (Asie)");
    expect(peking.confidence).toBe("low");
    const newYork = estimateTripTotalCost(trip({ destinationAirportCode: "JFK", country: "Spojené státy", nights: 7 }));
    expect(newYork.accommodationEstimateCzk).toBe(7 * 2800);
    const unknownEurope = estimateTripTotalCost(trip({ destinationAirportCode: "AEY", country: "Island", nights: 3 }));
    expect(unknownEurope.accommodationEstimateCzk).toBe(3 * 1400); // European default unchanged
  });
});
