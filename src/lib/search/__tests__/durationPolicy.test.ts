import { describe, expect, it } from "vitest";
import { buildDiscoverySteps, DISCOVERY_PROFILES } from "@/lib/discovery/serpapiProfiles";
import { buildSearchRequest } from "../searchService";
import {
  DEFAULT_DURATION_RULES,
  durationRules,
  durationSuitability,
  isRecommendedStay,
  pickRepresentative,
  resolveDurationPolicy,
  spansWeekend,
  suitabilityRankAdjustment,
  usableDestinationHours,
} from "../durationPolicy";
import { parseTravelWish } from "../parseTravelWish";
import { exploreDurationForRequest } from "@/lib/serpapi/searchParams";
import { parseTripLength } from "../tripLength";

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

describe("Czech trip-length semantics", () => {
  it("N nights stay N nights, N days are N − 1 nights", () => {
    expect(parseTripLength(norm("na 3 noci"))).toMatchObject({ kind: "explicit", minNights: 3, maxNights: 3 });
    expect(parseTripLength(norm("3 dny v Římě"))).toMatchObject({ minNights: 2, maxNights: 2 });
    expect(parseTripLength(norm("na 5 dní"))).toMatchObject({ minNights: 4, maxNights: 4 });
    expect(parseTripLength(norm("4-6 dní"))).toMatchObject({ minNights: 3, maxNights: 5 });
    expect(parseTripLength(norm("3 až 5 nocí"))).toMatchObject({ minNights: 3, maxNights: 5 });
  });

  it("understands word numerals", () => {
    expect(parseTripLength(norm("Na dvě noci do Barcelony"))).toMatchObject({ minNights: 2, maxNights: 2 });
    expect(parseTripLength(norm("na tři dny"))).toMatchObject({ minNights: 2, maxNights: 2 });
    expect(parseTripLength(norm("pět nocí u moře"))).toMatchObject({ minNights: 5, maxNights: 5 });
  });

  it("týden ≈ 7 nights, dva týdny ≈ 14, weekends are weekends", () => {
    expect(parseTripLength(norm("Na týden k moři"))).toMatchObject({ minNights: 6, maxNights: 8 });
    expect(parseTripLength(norm("dva týdny na ostrově"))).toMatchObject({ minNights: 13, maxNights: 15 });
    expect(parseTripLength(norm("Na víkend k moři"))).toMatchObject({ kind: "weekend", extended: false });
    expect(parseTripLength(norm("prodloužený víkend v Itálii"))).toMatchObject({ kind: "weekend", extended: true });
  });

  it("does not mistake date phrases for lengths", () => {
    expect(parseTripLength(norm("první týden v červnu"))).toBeUndefined();
    expect(parseTripLength(norm("příští týden do Londýna"))).toBeUndefined();
    expect(parseTripLength(norm("Kamkoliv levně"))).toBeUndefined();
  });
});

describe("intent-aware duration policy", () => {
  it("explicit constraints win (Na dvě noci do Barcelony stays 2 nights)", () => {
    const r = parseTravelWish("Na dvě noci do Barcelony");
    expect([r.minNights, r.maxNights]).toEqual([2, 2]);
    expect(r.durationSource).toBe("explicit");
    expect(r.durationPolicy?.ideal).toEqual([2, 2]);
  });

  it("Na týden k moři means about 7 nights", () => {
    const r = parseTravelWish("Na týden k moři");
    expect([r.minNights, r.maxNights]).toEqual([6, 8]);
    expect(r.durationPolicy?.intent).toBe("beach");
    expect(exploreDurationForRequest(r).value).toBe("2");
  });

  it("Kamkoliv levně stays broad", () => {
    const r = parseTravelWish("Kamkoliv levně");
    expect(r.durationPolicy).toMatchObject({ intent: "anywhere", source: "intent", ideal: [2, 7], acceptable: [1, 10] });
    expect([r.minNights, r.maxNights]).toEqual([1, 10]);
    // Explore keeps the weekend bucket → the same cheap destinations as before.
    expect(exploreDurationForRequest(r).value).toBe("1");
  });

  it("Na víkend k moři never becomes a week", () => {
    const r = parseTravelWish("Na víkend k moři");
    expect(r.durationPolicy).toMatchObject({ intent: "beachWeekend", ideal: [3, 4] });
    expect(r.maxNights).toBeLessThanOrEqual(4);
    expect(exploreDurationForRequest(r).value).toBe("1");
  });

  it("beach without a length prefers 5–8 nights (min 4 recommended); city break 2–3", () => {
    expect(parseTravelWish("K moři v lednu").durationPolicy).toMatchObject({ intent: "beach", ideal: [5, 8], acceptable: [4, 10], recommendedMin: 4 });
    expect(parseTravelWish("City break v únoru").durationPolicy).toMatchObject({ intent: "cityBreak", ideal: [2, 3] });
    expect(parseTravelWish("Na ostrov v létě").durationPolicy).toMatchObject({ intent: "island", ideal: [7, 10] });
    expect(parseTravelWish("Poznávací výlet, památky").durationPolicy).toMatchObject({ intent: "sightseeing", ideal: [3, 5] });
  });

  it("destination traits are not intent (Dubrovnik is on the sea, the wish is not a beach holiday)", () => {
    expect(parseTravelWish("Do Dubrovniku v červnu").durationPolicy?.intent).toBe("anywhere");
  });

  it("last minute is detected from the wish or a near window", () => {
    const now = new Date("2026-12-04T09:00:00Z");
    expect(resolveDurationPolicy({ wish: "last minute k moři", destinationMode: "sea" }, { now }).lastMinute).toBe(true);
    expect(resolveDurationPolicy({ wish: "", dateTo: "2026-12-15" }, { now }).lastMinute).toBe(true);
    expect(resolveDurationPolicy({ wish: "", dateTo: "2027-03-15" }, { now }).lastMinute).toBe(false);
  });

  it("advanced-filter nights and discovery profile ranges are explicit and untouched", () => {
    const r = buildSearchRequest({ wish: "K moři", overrides: { minNights: 3, maxNights: 3 } });
    expect([r.minNights, r.maxNights, r.durationSource]).toEqual([3, 3, "explicit"]);
    for (const step of buildDiscoverySteps(DISCOVERY_PROFILES, new Date("2026-12-04T09:00:00Z"))) {
      const req = buildSearchRequest(step.input);
      expect([req.minNights, req.maxNights]).toEqual([step.input.overrides?.minNights, step.input.overrides?.maxNights]);
      expect(req.durationSource).toBe("explicit");
    }
  });

  it("a cleared length is broad; overrides of the destination type re-resolve the intent", () => {
    expect(buildSearchRequest({ wish: "Na dvě noci k moři", cleared: ["length"] })).toMatchObject({ minNights: 2, maxNights: 14, durationSource: "cleared" });
    expect(buildSearchRequest({ wish: "Kamkoliv", overrides: { destinationMode: "sea" } }).durationPolicy?.intent).toBe("beach");
  });

  it("policy rules are configurable via env (ideal range), acceptable always contains ideal", () => {
    const rules = durationRules({ DURATION_POLICY_BEACH: "6-9", DURATION_POLICY_WEEKEND: "garbage" });
    expect(rules.beach.ideal).toEqual([6, 9]);
    expect(rules.beach.acceptable[0]).toBeLessThanOrEqual(6);
    expect(rules.weekend).toEqual(DEFAULT_DURATION_RULES.weekend);
  });
});

describe("duration suitability (bounded, isolated)", () => {
  const beach = DEFAULT_DURATION_RULES.beach;

  it("is 1 inside the ideal range, decreases outside, 0 outside the acceptable range", () => {
    expect(durationSuitability({ nights: 7 }, beach)).toBe(1);
    expect(durationSuitability({ nights: 4 }, beach)).toBe(0.8);
    expect(durationSuitability({ nights: 2 }, beach)).toBe(0);
    expect(durationSuitability({ nights: 12 }, beach)).toBe(0);
  });

  it("unknown destination time never counts as bad; known short time costs at most 0.15", () => {
    expect(durationSuitability({ nights: 7, usableHours: undefined }, beach)).toBe(1);
    expect(durationSuitability({ nights: 7, usableHours: 10 }, beach)).toBeGreaterThanOrEqual(0.85);
    expect(usableDestinationHours({ dates: { depart: "2027-01-10", return: "2027-01-12" }, outboundSegments: [], returnTime: "" })).toBeUndefined();
    expect(
      usableDestinationHours({ dates: { depart: "2027-01-10", return: "2027-01-12" }, outboundSegments: [{ arrivalDateTime: "2027-01-10T22:00:00" }], returnTime: "06:00" }),
    ).toBe(32);
  });

  it("ranking adjustment is bounded to −8…0 and recommendation needs the minimum stay", () => {
    expect(suitabilityRankAdjustment(1)).toBe(0);
    expect(suitabilityRankAdjustment(0)).toBe(-8);
    expect(isRecommendedStay({ nights: 3 }, beach)).toBe(false);
    expect(isRecommendedStay({ nights: 5 }, beach)).toBe(true);
  });

  it("representative offer stays the cheapest unless a suited stay is ≤ 10 % (min 300 Kč) dearer", () => {
    const oneNight = { id: "a", priceCzk: 1000, nights: 1 };
    const threeNights = { id: "b", priceCzk: 1250, nights: 3 };
    const expensive = { id: "c", priceCzk: 2000, nights: 3 };
    expect(pickRepresentative([oneNight, threeNights]).id).toBe("b");
    expect(pickRepresentative([oneNight, expensive]).id).toBe("a");
    expect(pickRepresentative([{ id: "d", priceCzk: 900, nights: 3 }, threeNights]).id).toBe("d");
  });

  it("representative offer weighs known usable time (midnight arrival, 6 am return) but never unknown times", () => {
    type Stay = { id: string; priceCzk: number; nights: number; usableHours?: number };
    const stay = (o: Stay) => ({ nights: o.nights, usableHours: o.usableHours });
    const lateEarly: Stay = { id: "late", priceCzk: 1111, nights: 4, usableHours: 79 };
    const daytime: Stay = { id: "day", priceCzk: 1168, nights: 4, usableHours: 103 };
    const unknown: Stay = { id: "unknown", priceCzk: 1111, nights: 4 };
    const farDearer: Stay = { id: "dear", priceCzk: 1600, nights: 4, usableHours: 103 };
    expect(pickRepresentative([lateEarly, daytime], undefined, stay).id).toBe("day");
    expect(pickRepresentative([unknown, daytime], undefined, stay).id).toBe("unknown");
    expect(pickRepresentative([lateEarly, farDearer], undefined, stay).id).toBe("late");
    // Without stay facts the behaviour is unchanged (price + nights only).
    expect(pickRepresentative([lateEarly, daytime]).id).toBe("late");
  });

  it("weekend stays include a Friday or Saturday night", () => {
    expect(spansWeekend("2027-02-04", "2027-02-08")).toBe(true); // Thu → Mon
    expect(spansWeekend("2027-02-08", "2027-02-11")).toBe(false); // Mon → Thu
  });
});
