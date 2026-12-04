import { describe, expect, it } from "vitest";
import { observedAt } from "@/lib/discovery/offerFactory";
import { assessReference, itineraryObservations, priceInsightsFor, productKey, referencePoints } from "../priceEvidence";
import { quantile, summarize } from "../priceStats";
import { NOW, obs, offer, routeDates } from "./offerBuilder";

describe("price statistics", () => {
  it("median and quartiles are robust to one junk fare", () => {
    expect(summarize([2000, 2100, 2200, 2300, 105000])).toMatchObject({ count: 5, min: 2000, median: 2200, p25: 2100 });
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });

  it("ignores non-positive and non-finite prices", () => {
    expect(summarize([0, -5, Number.NaN, 1000])).toMatchObject({ count: 1, median: 1000 });
    expect(summarize([])).toBeUndefined();
  });
});

describe("reference groups", () => {
  it("one point per trip and product: repeated checks and variants of one date count once (cheapest)", () => {
    const a = offer({ dest: "KRK", depart: "2027-01-10", price: 1200 });
    const b = { ...offer({ dest: "KRK", depart: "2027-01-10", price: 1000 }), id: "variant" };
    expect(referencePoints([a, b, a], NOW).map((o) => o.priceCzk)).toEqual([1000]);
  });

  it("observations older than 45 days are no reference", () => {
    const old = offer({ dest: "KRK", price: 1000, lastCheckedAt: "2026-10-01T00:00:00Z" });
    expect(referencePoints([old], NOW)).toEqual([]);
  });

  it("product = direct/connecting × checked baggage or not", () => {
    expect(productKey(offer({ price: 1 }))).toBe("direct|basic");
    expect(productKey(offer({ price: 1, direct: false, baggage: ["checked bag 23 kg"] }))).toBe("connecting|checked");
  });

  it("falls back from route-period to route to region, with decreasing confidence", () => {
    const target = offer({ origin: "PED", dest: "ALC", depart: "2027-06-01", price: 1000 });
    const period = routeDates({ origin: "PED", dest: "ALC", depart: "2027-06-01" }, [2000, 2100, 2200, 2300, 2400]);
    expect(assessReference(target, referencePoints(period, NOW))).toMatchObject({ level: "route-period", confidence: "medium" });
    const otherSeason = routeDates({ origin: "PED", dest: "ALC", depart: "2027-01-10" }, [2000, 2100, 2200, 2300, 2400]);
    expect(assessReference(target, referencePoints(otherSeason, NOW))).toMatchObject({ level: "route", confidence: "medium" });
    expect(assessReference(target, [])).toEqual({ level: "none" });
  });

  it("a label always names its basis and never a percentage", () => {
    const target = offer({ origin: "PED", dest: "ALC", depart: "2027-01-20", price: 1200 });
    const pool = [target, ...routeDates({ origin: "PED", dest: "ALC", depart: "2027-01-20" }, [2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900])];
    const [insight] = priceInsightsFor([target], pool, NOW)[target.id];
    expect(insight.title).toBe("Mimořádná příležitost");
    expect(insight.detail).toContain("8 jiných termínů na trase Pardubice → Alicante");
    expect(insight.detail).not.toMatch(/%/);
  });
});

describe("exact itinerary history", () => {
  it("only like-for-like observations (same provider); legacy points without provenance are left out", () => {
    const o = offer({ price: 900, history: [{ at: "2026-12-01T08:00:00Z", priceCzk: 1500, source: "scan" }, obs("2026-12-02T08:00:00Z", 1000, "serpapi-explore"), obs("2026-12-03T08:00:00Z", 950), obs("2026-12-04T09:00:00Z", 900)] });
    expect(itineraryObservations(o).map((x) => x.priceCzk)).toEqual([950, 900]);
  });

  it("consecutive repeats of one price (re-served cached answers) collapse", () => {
    const o = offer({ price: 900, history: [obs("2026-12-02T08:00:00Z", 1000), obs("2026-12-03T08:00:00Z", 1000), obs("2026-12-04T09:00:00Z", 900)] });
    expect(itineraryObservations(o).map((x) => x.priceCzk)).toEqual([1000, 900]);
  });
});

describe("observation time", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  it("is the earliest of the catalogue check and the provider's processed_at, never in the future", () => {
    expect(observedAt({ sourceDataAt: "2026-12-04T08:00:00Z" }, now)).toBe("2026-12-04T08:00:00.000Z");
    expect(observedAt({ checkedAt: "2026-12-03T08:00:00Z", sourceDataAt: "2026-12-04T08:00:00Z" }, now)).toBe("2026-12-03T08:00:00.000Z");
    expect(observedAt({ sourceDataAt: "2026-12-05T08:00:00Z" }, now)).toBe(now.toISOString());
    expect(observedAt({}, now)).toBe(now.toISOString());
  });
});
