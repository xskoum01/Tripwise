import { describe, expect, it } from "vitest";
import { parseDestinations } from "@/lib/search/destinationParser";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import { SerpApiExploreAdapter } from "@/lib/search/adapters/serpapiExploreAdapter";
import { SerpApiFlightsAdapter } from "@/lib/search/adapters/serpapiFlightsAdapter";
import { CreditBudget } from "../budget";
import { exactDatesOf, exploreDurationFor, exploreMonthFor } from "../searchParams";
import explore from "./fixtures/explore-prg.json";
import flights from "./fixtures/flights-prg-fco.json";
import returns from "./fixtures/flights-prg-fco-returns.json";
import { makeClient, mockFetch } from "./helpers";

describe("Czech destination parsing", () => {
  it("recognises specific destinations including declension", () => {
    expect(parseDestinations("Chci do Říma v lednu").codes).toEqual(["FCO", "CIA"]);
    expect(parseDestinations("víkend v Lisabonu").codes).toEqual(["LIS"]);
    expect(parseDestinations("letenky do Malagy z Vídně").codes).toEqual(["AGP"]);
    expect(parseDestinations("Londýn nebo Paříž").codes.slice(0, 2)).toEqual(["STN", "CDG"]);
  });

  it("does not confuse countries or flexible wishes with cities", () => {
    expect(parseDestinations("týden v Portugalsku").codes).toEqual([]);
    expect(parseDestinations("týden v Portugalsku").areaLabel).toBe("Portugalsko");
    expect(parseDestinations("kamkoli k moři v červnu do 5000 Kč").codes).toEqual([]);
    expect(parseDestinations("prodloužený víkend v Itálii").areaId).toBe("/m/03rjj");
  });

  it("feeds the parsed destination into the request (→ Google Flights strategy)", () => {
    expect(parseTravelWish("Praha → Řím v lednu na 5 nocí").destinationCodes).toContain("FCO");
    expect(parseTravelWish("Kamkoli k moři v lednu").destinationCodes).toBeUndefined();
  });
});

describe("Explore parameter mapping", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  it("maps nights to Explore trip lengths", () => {
    expect(exploreDurationFor(2, 3).value).toBe("1");
    expect(exploreDurationFor(6, 8).value).toBe("2");
    expect(exploreDurationFor(12, 14).value).toBe("3");
  });
  it("supports only the next 6 months and explains the limit", () => {
    expect(exploreMonthFor({ targetMonth: 1 }, now).month).toBe("1");
    expect(exploreMonthFor({ targetMonth: 7 }, now)).toEqual({ month: "", note: expect.stringContaining("6 měsících") });
    expect(exploreMonthFor({ dateFrom: "2027-01-28", dateTo: "2027-02-10" }, now).month).toBe("0");
  });
  it("uses exact dates only for explicit date ranges", () => {
    expect(exactDatesOf({ dateFrom: "2027-01-15", dateTo: "2027-01-21" })).toEqual({ outbound: "2027-01-15", inbound: "2027-01-21" });
    expect(exactDatesOf({ dateFrom: "2027-01-01", dateTo: "2027-01-31", datePrecision: "month" })).toBeUndefined();
  });
});

const baseRequest = parseTravelWish("", { origins: ["PRG", "VIE"] });

describe("SerpApi adapters", () => {
  it("Explore: one paid search per origin within the per-search cap", async () => {
    const { impl, calls } = mockFetch([{ body: explore }, { body: explore }]);
    const { client, config } = makeClient(impl);
    const result = await new SerpApiExploreAdapter(client, config, () => new Date("2026-12-03T12:00:00Z")).searchTrips({ ...baseRequest, targetMonth: 1, creditBudget: new CreditBudget(3) });
    expect(result.status).toBe("success");
    expect(calls).toHaveLength(2);
    expect(result.creditsUsed).toBe(2);
    expect(result.results.every((t) => t.completeness === "price-only")).toBe(true);
    expect(calls.every((c) => c.url.includes("arrival_area_id=%2Fm%2F02j9z"))).toBe(true);
  });

  it("Explore: two parallel origins with one credit left send exactly one request", async () => {
    const { impl, calls } = mockFetch([{ body: explore, delayMs: 15 }, { body: explore, delayMs: 15 }]);
    const { client, config } = makeClient(impl);
    const budget = new CreditBudget(3);
    budget.spend(2);
    const result = await new SerpApiExploreAdapter(client, config, () => new Date("2026-12-03T12:00:00Z")).searchTrips({ ...baseRequest, targetMonth: 1, creditBudget: budget });
    expect(calls).toHaveLength(1);
    expect(budget.used).toBe(3);
    expect(result.creditsUsed).toBe(1);
    expect(result.warnings.join(" ")).toMatch(/limit|kredit/i);
  });

  it("Explore: empty results are not an error", async () => {
    const { impl } = mockFetch([{ body: { destinations: [] } }, { body: { destinations: [] } }]);
    const { client, config } = makeClient(impl);
    const result = await new SerpApiExploreAdapter(client, config).searchTrips(baseRequest);
    expect(result.status).toBe("success");
    expect(result.results).toHaveLength(0);
  });

  it("Explore: an exhausted quota is reported as skipped without network calls (fallback takes over)", async () => {
    const { impl, calls } = mockFetch([]);
    const { client, config } = makeClient(impl);
    const blocked = makeClient(impl, { ...config, monthlyLimit: 0 });
    const result = await new SerpApiExploreAdapter(blocked.client, blocked.config).searchTrips(baseRequest);
    expect(result.status).toBe("skipped");
    expect(result.results).toHaveLength(0);
    expect(calls).toHaveLength(0);
    void client;
  });

  it("Flights: exact dates → outbound search + return leg resolution", async () => {
    const { impl, calls } = mockFetch([{ body: flights }, { body: returns }]);
    const { client, config } = makeClient(impl);
    const request = { ...baseRequest, origins: ["PRG" as const], destinationCodes: ["FCO"], dateFrom: "2027-01-15", dateTo: "2027-01-21", datePrecision: undefined, creditBudget: new CreditBudget(3) };
    const result = await new SerpApiFlightsAdapter(client, config).searchTrips(request);
    expect(result.status).toBe("success");
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain("departure_token=");
    const complete = result.results.filter((t) => t.completeness === "complete");
    const partial = result.results.filter((t) => t.completeness === "outbound-only");
    expect(complete).toHaveLength(1);
    expect(partial.every((t) => t.inboundSegments.length === 0)).toBe(true);
  });

  it("Flights: a failed return lookup leaves options outbound-only", async () => {
    const { impl } = mockFetch([{ body: flights }, { status: 500, body: { error: "Internal error" } }]);
    const { client, config } = makeClient(impl);
    const request = { ...baseRequest, origins: ["PRG" as const], destinationCodes: ["FCO"], dateFrom: "2027-01-15", dateTo: "2027-01-21", datePrecision: undefined };
    const result = await new SerpApiFlightsAdapter(client, config).searchTrips(request);
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results.every((t) => t.completeness === "outbound-only")).toBe(true);
  });
});
