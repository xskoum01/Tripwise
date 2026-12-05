import { describe, expect, it } from "vitest";
import type { EurotripLeg } from "@/lib/eurotrip/types";
import { compareOpenJaw } from "../economics";
import { groundLink, groundTransportTable, nearbyReturnAirports } from "../groundTransport";
import { resolveReturnAirports } from "../service";

const leg = (from: string, to: string, date: string, priceCzk: number, extra: Partial<EurotripLeg> = {}): EurotripLeg => ({
  from,
  to,
  date,
  priceCzk,
  originalPrice: { amount: priceCzk, currency: "CZK" },
  stops: 0,
  durationMin: 150,
  source: "google-flights",
  observedAt: "2026-12-04T10:00:00Z",
  completeness: "complete",
  ...extra,
});

const OUT = [leg("PRG", "BCN", "2027-03-05", 1300), leg("PRG", "BCN", "2027-03-05", 1900, { stops: 1 })];

describe("open-jaw economics", () => {
  it("recommends another airport only when the saving survives the transport home", () => {
    // Round trip 4 000 Kč; one-way home 2 400; to Vienna 900 (+ 450 Kč / 4,5 h bus) → total 2 650.
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 1, preference: "public", outbound: OUT, inbound: [leg("BCN", "PRG", "2027-03-12", 2400), leg("BCN", "VIE", "2027-03-12", 900)] });
    expect(c.recommended?.returnAirport).toBe("VIE");
    expect(c.recommended).toMatchObject({ flightsPerPersonCzk: 2200, totalCzk: 2650, savingCzk: 1350 });
    expect(c.options[0].returnAirport).toBe("VIE");
  });

  it("does not recommend an airport just because the flight is cheaper", () => {
    // Flights to Vienna 200 Kč cheaper, but 450 Kč and 4,5 h transport → more expensive overall.
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 3700, adults: 2, preference: "public", outbound: OUT, inbound: [leg("BCN", "PRG", "2027-03-12", 2400), leg("BCN", "VIE", "2027-03-12", 2200)] });
    expect(c.recommended).toBeUndefined();
    const vie = c.options.find((o) => o.returnAirport === "VIE")!;
    expect(vie.verdict).toBe("not-worth");
    expect(vie.totalCzk).toBe((1300 + 2200 + 450) * 2);
  });

  it("too long a detour is not worth it even with a saving", () => {
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 5000, adults: 1, preference: "public", outbound: OUT, inbound: [leg("BCN", "KTW", "2027-03-12", 500), leg("BCN", "VIE", "2027-03-12", 500)] });
    const ktw = c.options.find((o) => o.returnAirport === "KTW")!;
    expect(ktw.savingCzk).toBeGreaterThan(1000);
    expect(ktw.verdict).toBe("not-worth"); // 360 min > 300 min default
    expect(ktw.reasons.some((r) => r.includes("prodlouží"))).toBe(true);
    expect(c.options.find((o) => o.returnAirport === "VIE")!.verdict).toBe("recommended"); // 270 min is acceptable
  });

  it("car at the departure airport: the trip back to the car is counted and explained", () => {
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 2, preference: "car", outbound: OUT, inbound: [leg("BCN", "BRQ", "2027-03-12", 800)] });
    const brq = c.options.find((o) => o.returnAirport === "BRQ")!;
    expect(brq.totalCzk).toBe((1300 + 800 + 250) * 2);
    expect(brq.reasons[0]).toContain("Auto čeká na letišti odletu");
    expect(brq.verdict).toBe("recommended");
  });

  it("unknown ground transport or a flexible arrangement → uncertain, no promised saving", () => {
    const unknown = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 1, preference: "public", outbound: OUT, inbound: [leg("BCN", "MUC", "2027-03-12", 500)] });
    expect(unknown.options[0]).toMatchObject({ returnAirport: "MUC", verdict: "uncertain", totalCzk: undefined, savingCzk: undefined });
    expect(unknown.recommended).toBeUndefined();
    const flexible = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 1, preference: "flexible", outbound: OUT, inbound: [leg("BCN", "VIE", "2027-03-12", 500)] });
    expect(flexible.options[0].verdict).toBe("uncertain");
    expect(flexible.recommended).toBeUndefined();
  });

  it("uses genuine one-way prices only; no outbound one-way → no comparison", () => {
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 1, preference: "public", outbound: [], inbound: [leg("BCN", "VIE", "2027-03-12", 500)] });
    expect(c.options).toHaveLength(0);
    expect(c.notes[0]).toContain("nenašel jednosměrný let tam");
  });

  it("the same-airport pair of one-way tickets is shown for comparison, cheapest leg per airport", () => {
    const c = compareOpenJaw({ origin: "PRG", destination: "BCN", baselinePerPersonCzk: 4000, adults: 1, preference: "public", outbound: OUT, inbound: [leg("BCN", "PRG", "2027-03-12", 2600), leg("BCN", "PRG", "2027-03-12", 2400)] });
    expect(c.options).toHaveLength(1);
    expect(c.options[0]).toMatchObject({ verdict: "same-airport", inbound: { priceCzk: 2400 }, totalCzk: 3700, savingCzk: 300 });
  });
});

describe("ground transport and return airports", () => {
  it("symmetric estimates, same airport is free, unknown pairs stay unknown", () => {
    expect(groundLink("VIE", "PRG")).toEqual(groundLink("PRG", "VIE"));
    expect(groundLink("PRG", "PRG")).toEqual({ priceCzk: 0, minutes: 0 });
    expect(groundLink("PRG", "MUC")).toBeUndefined();
    expect(groundTransportTable({ OPEN_JAW_GROUND_TRANSPORT: "VIE-PRG:500:240" })["PRG-VIE"]).toEqual({ priceCzk: 500, minutes: 240 });
  });

  it("nearby airports are ordered by travel time and exclude the origin and destination", () => {
    expect(nearbyReturnAirports("PRG").slice(0, 3)).toEqual(["PED", "BRQ", "OSR"]);
    expect(resolveReturnAirports("PRG", "BCN", undefined)).not.toContain("PRG");
    expect(resolveReturnAirports("VIE", "BTS", undefined)).not.toContain("BTS");
    // One alternative per comparison: with the home airport that is two arrival airports, the live-verified shape.
    expect(resolveReturnAirports("PRG", "BCN", ["vie", "VIE", "PRG", "XXXX", "BRQ", "KTW", "OSR", "PED"])).toEqual(["VIE"]);
    expect(resolveReturnAirports("PRG", "BCN", undefined)).toHaveLength(1);
  });
});

describe("open-jaw — recorded live answer and flag", () => {
  it("an empty Google Flights answer (live 2026-12-04) yields no legs and no recommendation", async () => {
    const { flightsOneWayToLegs } = await import("@/lib/serpapi/oneWayNormalize");
    const recorded = (await import("./flights-oneway-stn-multi-empty.json")).default;
    const legs = flightsOneWayToLegs(recorded.data as never, { from: "STN", to: "PRG,PED,BRQ,OSR,VIE", date: "2027-01-30", adults: 1, currency: "CZK", now: new Date("2026-12-04T12:00:00Z") });
    expect(legs).toHaveLength(0);
    const c = compareOpenJaw({ origin: "PRG", destination: "STN", baselinePerPersonCzk: 1119, adults: 1, preference: "public", outbound: OUT.map((l) => ({ ...l, to: "STN" })), inbound: legs });
    expect(c.options).toHaveLength(0);
    expect(c.recommended).toBeUndefined();
  });

  it("two arrival airports in one request (live 2026-12-05, BCN → PRG,VIE): every flight keeps the airport it lands at", async () => {
    const { flightsOneWayToLegs } = await import("@/lib/serpapi/oneWayNormalize");
    const recorded = (await import("./flights-oneway-bcn-prg-vie.json")).default;
    const legs = flightsOneWayToLegs(recorded as never, { from: "BCN", to: "PRG,VIE", date: "2027-02-19", adults: 1, currency: "CZK", now: new Date("2026-12-05T04:03:00Z") });
    expect(new Set(legs.map((l) => l.to))).toEqual(new Set(["PRG", "VIE"]));
    expect(legs.filter((l) => l.to === "VIE").length).toBeGreaterThan(0);
    expect(Math.min(...legs.filter((l) => l.to === "PRG").map((l) => l.priceCzk))).toBe(1342);
    expect(Math.min(...legs.filter((l) => l.to === "VIE").map((l) => l.priceCzk))).toBe(1098);
  });

  it("is off unless OPEN_JAW_ENABLED=true", async () => {
    const { isOpenJawEnabled } = await import("../config");
    expect(isOpenJawEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isOpenJawEnabled({ OPEN_JAW_ENABLED: "true" } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });

  it("multi-arrival normalisation keeps the airport each flight really lands at", async () => {
    const { flightsOneWayToLegs } = await import("@/lib/serpapi/oneWayNormalize");
    const seg = (from: string, to: string, dep: string, arr: string) => ({ departure_airport: { id: from, time: dep }, arrival_airport: { id: to, time: arr }, airline: "Ryanair", flight_number: "FR 1", duration: 120 });
    const body = {
      best_flights: [
        { flights: [seg("STN", "VIE", "2027-01-30 06:00", "2027-01-30 09:00")], price: 900, total_duration: 120 },
        { flights: [seg("STN", "PRG", "2027-01-30 07:00", "2027-01-30 10:00")], price: 1400, total_duration: 120 },
        { flights: [seg("STN", "MUC", "2027-01-30 07:00", "2027-01-30 10:00")], price: 500, total_duration: 120 },
        { flights: [seg("STN", "PRG", "2027-01-31 07:00", "2027-01-31 10:00")], price: 300, total_duration: 120 },
      ],
    };
    const legs = flightsOneWayToLegs(body as never, { from: "STN", to: "PRG,VIE", date: "2027-01-30", adults: 1, currency: "CZK", now: new Date("2026-12-04T12:00:00Z") });
    expect(legs.map((l) => [l.to, l.priceCzk])).toEqual([["VIE", 900], ["PRG", 1400]]);
  });
});
