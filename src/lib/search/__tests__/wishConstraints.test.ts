import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { reappliedConstraints, withoutClearedFields } from "@/lib/search/constraintFields";
import { chipsForRequest } from "@/lib/search/requestChips";
import { buildSearchRequest } from "@/lib/search/searchService";
import { exactDatesOf, serpStopsParam } from "@/lib/serpapi/searchParams";
import { detectUnsupported, parseAdults, parseBudget, parseExactDates, parseMaxStops, parseMinTemperature, parseSeason, wantsDirectOnly, wantsNoEarlyFlights } from "@/lib/search/wishConstraints";

const NOW = new Date("2026-12-04T09:00:00Z");
const n = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

describe("budget parsing", () => {
  it("never reads a date, connections, nights or degrees as money", () => {
    expect(parseBudget(n("Od 10. do 20. června"), undefined)).toBeUndefined();
    expect(parseBudget(n("do 20.6."), undefined)).toBeUndefined();
    expect(parseBudget(n("Do Lisabonu max 1 přestup"), undefined)).toBeUndefined();
    expect(parseBudget(n("Kamkoliv do 3 dnů"), undefined)).toBeUndefined();
    expect(parseBudget(n("K moři do 25 °C"), undefined)).toBeUndefined();
    expect(parseBudget(n("Za 14 dní k moři"), undefined)).toBeUndefined();
  });

  it("reads money with and without a unit or thousands separator", () => {
    expect(parseBudget(n("Letenka do 3000 Kč"), undefined)).toEqual({ amount: 3000, kind: "flight", party: false });
    expect(parseBudget(n("K moři do 4 000 Kč za letenku"), undefined)?.amount).toBe(4000);
    expect(parseBudget(n("Z Prahy do Londýna za 1500"), undefined)?.amount).toBe(1500);
    expect(parseBudget(n("do 20.000 Kč"), undefined)?.amount).toBe(20000);
  });

  it("tells a whole-trip budget from a ticket budget", () => {
    expect(parseBudget(n("Celý výlet do 10000 Kč"), undefined)?.kind).toBe("total");
    expect(parseBudget(n("Letní dovolená celkem do 15000"), undefined)?.kind).toBe("total");
    expect(parseBudget(n("Letenky pro dva na dovolenou do 3000 Kč"), 2)).toEqual({ amount: 3000, kind: "flight", party: false });
    expect(parseBudget(n("Dovolená pro dva do 20000 Kč"), 2)).toEqual({ amount: 20000, kind: "total", party: true });
    expect(parseBudget(n("Dovolená pro dva do 20000 Kč na osobu"), 2)?.party).toBe(false);
  });
});

describe("travellers, comfort and weather", () => {
  it("parses party size", () => {
    expect(parseAdults(n("Levná dovolená u moře pro dva"))).toBe(2);
    expect(parseAdults(n("pro 4 osoby"))).toBe(4);
    expect(parseAdults(n("s manželkou do Říma"))).toBe(2);
    expect(parseAdults(n("Do Říma na dvě noci"))).toBeUndefined();
    expect(parseAdults(n("pro 3 noci"))).toBeUndefined();
  });

  it("parses direct flights, max connections and early departures", () => {
    expect(wantsDirectOnly(n("Pouze přímé lety"))).toBe(true);
    expect(wantsDirectOnly(n("Chci letět přímým letem do Malagy"))).toBe(true);
    expect(wantsDirectOnly(n("Kamkoliv levně"))).toBe(false);
    expect(parseMaxStops(n("Maximálně jeden přestup"))).toBe(1);
    expect(parseMaxStops(n("max 1 přestup"))).toBe(1);
    expect(parseMaxStops(n("nejvýš s jedním přestupem"))).toBe(1);
    expect(parseMaxStops(n("Co nejlevněji, ale bez šílených přestupů"))).toBe(1);
    expect(wantsNoEarlyFlights(n("Nechci odlétat brzy ráno"))).toBe(true);
    expect(wantsNoEarlyFlights(n("Ráno na pláž"))).toBe(false);
  });

  it("parses minimum temperature phrases only in a plausible range", () => {
    expect(parseMinTemperature(n("Někam, kde bude přes 25 stupňů"))).toBe(25);
    expect(parseMinTemperature(n("aspoň 22 °C"))).toBe(22);
    expect(parseMinTemperature(n("přes 2000 Kč"))).toBeUndefined();
  });

  it("reports recognized wishes it cannot apply", () => {
    expect(detectUnsupported(n("Odlet v pátek a návrat v neděli"))).toContain("weekday");
    expect(detectUnsupported(n("Odlet v pátek po práci"))).toEqual(expect.arrayContaining(["weekday", "departAfter"]));
    expect(detectUnsupported(n("Nejpozději zpět v neděli večer"))).toContain("returnBy");
    expect(detectUnsupported(n("Na týden k moři v červnu"))).toEqual([]);
  });
});

describe("dates", () => {
  it("parses exact trip dates as departure + return", () => {
    expect(parseExactDates(n("Od 10. do 20. června"), NOW)).toMatchObject({ depart: "2027-06-10", return: "2027-06-20", nights: 10 });
    expect(parseExactDates(n("12.–15. března"), NOW)).toMatchObject({ depart: "2027-03-12", return: "2027-03-15", nights: 3 });
    expect(parseExactDates(n("od 28. června do 5. července"), NOW)).toMatchObject({ depart: "2027-06-28", return: "2027-07-05", nights: 7 });
    expect(parseExactDates(n("10. 12. – 14. 12."), NOW)).toMatchObject({ depart: "2026-12-10", return: "2026-12-14" });
    expect(parseExactDates(n("od 28. prosince do 2. ledna"), NOW)).toMatchObject({ depart: "2026-12-28", return: "2027-01-02", nights: 5 });
    expect(parseExactDates(n("v polovině května"), NOW)).toBeUndefined();
  });

  it("resolves seasons to the upcoming one", () => {
    expect(parseSeason(n("Levné letenky na jaře"), NOW)).toMatchObject({ dateFrom: "2027-03-01", dateTo: "2027-05-31" });
    expect(parseSeason(n("Na začátku léta"), NOW)).toMatchObject({ dateFrom: "2027-06-01", dateTo: "2027-06-30" });
    expect(parseSeason(n("v zimě"), NOW)).toMatchObject({ dateFrom: "2026-12-04", dateTo: "2027-02-28" });
    expect(parseSeason(n("letenky do Říma"), NOW)).toBeUndefined();
  });

  it("treats a flexible advanced-filter window as flexible, not as one long trip", () => {
    expect(exactDatesOf({ dateFrom: "2027-06-01", dateTo: "2027-06-30", minNights: 6, maxNights: 8 })).toBeUndefined();
    expect(exactDatesOf({ dateFrom: "2027-06-01", dateTo: "2027-06-08", minNights: 6, maxNights: 8 })).toEqual({ outbound: "2027-06-01", inbound: "2027-06-08" });
    expect(exactDatesOf({ dateFrom: "2027-06-10", dateTo: "2027-06-20", datePrecision: "exact", minNights: 10, maxNights: 10 })).toEqual({ outbound: "2027-06-10", inbound: "2027-06-20" });
    expect(exactDatesOf({ dateFrom: "2027-06-01", dateTo: "2027-06-30", datePrecision: "month" })).toBeUndefined();
  });

  it("maps connections to SerpApi stops", () => {
    expect(serpStopsParam({ directOnly: true, maxStops: 1 })).toEqual({ stops: "1" });
    expect(serpStopsParam({ directOnly: false, maxStops: 1 })).toEqual({ stops: "2" });
    expect(serpStopsParam({ directOnly: false })).toEqual({});
  });
});

describe("search request (wish + chips + overrides)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => vi.useRealTimers());

  it("a destination named after 'do' is not a departure airport", () => {
    expect(buildSearchRequest({ wish: "s manželkou na prodloužený víkend do Vídně" }).origins).toEqual(["PRG", "VIE"]);
    expect(buildSearchRequest({ wish: "Z Brna do Prahy" }).origins).toEqual(["BRQ"]);
    expect(buildSearchRequest({ wish: "Odlet z Prahy, návrat klidně do Vídně" }).origins.sort()).toEqual(["PRG", "VIE"]);
  });

  it("splits a party total per person and undoes it when travellers are removed", () => {
    const request = buildSearchRequest({ wish: "Dovolená pro dva do 20000 Kč" });
    expect(request).toMatchObject({ adults: 2, maxBudget: 10000, budgetType: "total", budgetPartyTotal: 20000 });
    expect(chipsForRequest(request).map((c) => c.key)).toContain("travellers");
    expect(buildSearchRequest({ wish: "Dovolená pro dva do 20000 Kč", cleared: ["travellers"] })).toMatchObject({ adults: 1, maxBudget: 20000 });
    // Two travellers from the preferences do not turn a stated amount into a party total.
    expect(buildSearchRequest({ wish: "Dovolená do 20000 Kč", adults: 2 })).toMatchObject({ adults: 2, maxBudget: 20000, budgetType: "total" });
  });

  it("an explicit 'max 1 přestup' beats a direct-only default", () => {
    const request = buildSearchRequest({ wish: "Do Lisabonu max 1 přestup", directOnly: true });
    expect(request).toMatchObject({ directOnly: false, maxStops: 1, maxBudget: 7000 });
    expect(chipsForRequest(request).find((c) => c.key === "stops")?.label).toBe("max. 1 přestup");
    expect(buildSearchRequest({ wish: "Do Lisabonu max 1 přestup", cleared: ["stops"] }).maxStops).toBeUndefined();
  });

  it("a removed chip stays removed even when an advanced filter or preference sets it", () => {
    const withDirect = buildSearchRequest({ wish: "K moři", overrides: { directOnly: true } });
    expect(withDirect.directOnly).toBe(true);
    expect(buildSearchRequest({ wish: "K moři", overrides: { directOnly: true }, cleared: ["direct"] }).directOnly).toBe(false);
    expect(buildSearchRequest({ wish: "K moři", overrides: { maxBudget: 3000, budgetType: "flight" }, cleared: ["budget"] }).maxBudget).toBeUndefined();
    expect(buildSearchRequest({ wish: "Nechci odlétat brzy ráno", cleared: ["early"] }).avoidEarlyFlights).toBe(false);
  });

  it("re-applying a filter brings its constraint back", () => {
    expect(reappliedConstraints({ directOnly: true }, ["direct", "budget"])).toEqual(["direct"]);
    expect(reappliedConstraints({ directOnly: false }, ["direct"])).toEqual([]);
    expect(withoutClearedFields({ directOnly: true, maxBudget: 3000 }, ["direct"])).toEqual({ maxBudget: 3000 });
  });

  it("exact dates in the wish become an exact, explicit-length request", () => {
    const request = buildSearchRequest({ wish: "Barcelona 12.–15. března" });
    expect(request).toMatchObject({ dateFrom: "2027-03-12", dateTo: "2027-03-15", datePrecision: "exact", minNights: 3, maxNights: 3, durationSource: "explicit", maxBudget: 7000 });
    expect(exactDatesOf(request)).toEqual({ outbound: "2027-03-12", inbound: "2027-03-15" });
    expect(chipsForRequest(request).find((c) => c.key === "dates")?.label).toBe("12.–15. března 2027");
  });

  it("weekday and time wishes are applied (stated strict, inferred soft), no longer reported as unsupported", () => {
    const request = buildSearchRequest({ wish: "Odlet v pátek po práci" });
    expect(request.unsupportedConstraints).toHaveLength(0);
    expect(request).toMatchObject({ departWeekdays: [5], departAfter: "16:00", softConstraints: ["departAfter"] });
    expect(request.assumptions?.join(" ")).toContain("Po práci");
  });

  it("an unrecognised time wording is still reported, never silently dropped", () => {
    expect(buildSearchRequest({ wish: "Chci odpolední odlet" })).toMatchObject({ departAfter: "12:00", softConstraints: ["departAfter"] });
    expect(buildSearchRequest({ wish: "Nejpozději zpět, až se setmí" }).unsupportedConstraints).toHaveLength(1);
  });

  it("'Nejpozději zpět' bounds the departures so the whole trip fits, and the chip removes it", () => {
    const request = buildSearchRequest({ wish: "Týden u moře", overrides: { dateFrom: "2027-06-01", dateTo: "2027-06-30", latestReturn: "2027-06-30" } });
    expect(request.latestReturn).toBe("2027-06-30");
    expect(request.dateTo! <= "2027-06-24").toBe(true); // ≥ 6 nights must still end by 30. 6.
    const cleared = buildSearchRequest({ wish: "Týden u moře", overrides: { dateFrom: "2027-06-01", dateTo: "2027-06-30", latestReturn: "2027-06-30" }, cleared: ["dates"] });
    expect(cleared.latestReturn).toBeUndefined();
  });
});
