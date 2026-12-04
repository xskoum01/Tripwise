import { describe, expect, it } from "vitest";
import { normalizeText } from "@/lib/search/parseTravelWish";
import { checkSchedule, latestDepartureFor, tripTimesFrom } from "../schedule";
import { parseSchedule } from "../scheduleParser";

const p = (wish: string) => parseSchedule(normalizeText(wish));

describe("schedule parsing (Czech)", () => {
  it("weekdays", () => {
    expect(p("Odlet v pátek a návrat v neděli")).toMatchObject({ departWeekdays: [5], returnWeekdays: [0] });
    expect(p("víkend od pátku do neděle")).toMatchObject({ departWeekdays: [5], returnWeekdays: [0] });
    expect(p("pátek–neděle v Římě")).toMatchObject({ departWeekdays: [5], returnWeekdays: [0] });
    expect(p("z pátku na neděli")).toMatchObject({ departWeekdays: [5], returnWeekdays: [0] });
    expect(p("odlet ve čtvrtek nebo v pátek")).toMatchObject({ departWeekdays: [4, 5] });
    expect(p("v sobotu odlet k moři")).toMatchObject({ departWeekdays: [6] });
    expect(p("Nejpozději zpět v neděli večer")).toMatchObject({ returnWeekdays: [0], returnWeekdayLatest: true, returnBy: "23:59" });
    expect(p("zpět nejpozději v neděli")).toMatchObject({ returnWeekdays: [0], returnWeekdayLatest: true });
  });

  it("times: stated are strict, inferred are soft", () => {
    expect(p("Odlet po 16:00")).toMatchObject({ departAfter: "16:00" });
    expect(p("odlet po 16:00").softConstraints).toBeUndefined();
    expect(p("odlet v pátek od 17 h")).toMatchObject({ departWeekdays: [5], departAfter: "17:00" });
    expect(p("Odlet v pátek po práci")).toMatchObject({ departWeekdays: [5], departAfter: "16:00", softConstraints: ["departAfter"] });
    expect(p("zpět do 20:00")).toMatchObject({ returnBy: "20:00" });
    expect(p("přílet domů do 21 h")).toMatchObject({ returnBy: "21:00" });
    expect(p("Nechci přiletět v noci")).toMatchObject({ noNightArrival: true });
    expect(p("bez nočního příletu")).toMatchObject({ noNightArrival: true });
  });

  it("does not invent constraints", () => {
    for (const wish of ["Kamkoli k moři v lednu", "Víkend v Paříži", "Do Říma od 4. do 8. února", "Týden u moře do 9000 Kč", "Chci letět v noci levně", "první týden v červnu"]) {
      expect(p(wish).recognized).toEqual([]);
    }
  });
});

const seg = (dep: string, arr: string) => ({ departureDateTime: dep, arrivalDateTime: arr });

describe("schedule evaluation", () => {
  // 2027-01-15 is a Friday, 2027-01-17 a Sunday.
  const friSun = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-17", outbound: [seg("2027-01-15T17:30:00", "2027-01-15T19:10:00")], inbound: [seg("2027-01-17T20:00:00", "2027-01-17T21:40:00")] });
  const priceOnly = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-17" });

  it("weekdays are known from the dates, times only from segments", () => {
    expect(checkSchedule(friSun, { departWeekdays: [5], returnWeekdays: [0], departAfter: "16:00" }).status).toBe("met");
    expect(checkSchedule(priceOnly, { departWeekdays: [5], returnWeekdays: [0] }).status).toBe("met");
    expect(checkSchedule(priceOnly, { departWeekdays: [5], departAfter: "16:00" }).status).toBe("unknown");
    expect(checkSchedule(priceOnly, { departWeekdays: [4] }).status).toBe("violated");
  });

  it("never claims compliance for unknown times", () => {
    const v = checkSchedule(priceOnly, { departAfter: "16:00", noNightArrival: true });
    expect(v.status).toBe("unknown");
    expect(v.checks.every((c) => c.status === "unknown")).toBe(true);
    expect(v.checks[0].note).toContain("neznáme");
  });

  it("an overnight return breaks 'home that evening' and the return deadline", () => {
    const overnight = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-17", outbound: [seg("2027-01-15T18:00:00", "2027-01-15T20:00:00")], inbound: [seg("2027-01-17T22:30:00", "2027-01-18T00:40:00")] });
    expect(checkSchedule(overnight, { returnBy: "23:59" }).status).toBe("violated");
    expect(checkSchedule(overnight, { latestReturn: "2027-01-17" }).status).toBe("violated");
    expect(checkSchedule(overnight, { latestReturn: "2027-01-18" }).status).toBe("met");
    expect(checkSchedule(overnight, { noNightArrival: true }).status).toBe("violated");
  });

  it("return deadline with unknown times: the day before is safe, the same day is unverified", () => {
    expect(checkSchedule(priceOnly, { latestReturn: "2027-01-18" }).status).toBe("met");
    expect(checkSchedule(priceOnly, { latestReturn: "2027-01-17" }).status).toBe("unknown");
    expect(checkSchedule(priceOnly, { latestReturn: "2027-01-16" }).status).toBe("violated");
  });

  it("'nejpozději v neděli' allows an earlier return, not a later one", () => {
    const friSat = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-16" });
    const friMon = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-18" });
    const c = { returnWeekdays: [0], returnWeekdayLatest: true };
    expect(checkSchedule(friSat, c).status).toBe("met");
    expect(checkSchedule(friMon, c).status).toBe("violated");
  });

  it("soft constraints never exclude, they are reported as misses", () => {
    const morning = tripTimesFrom({ departDate: "2027-01-15", returnDate: "2027-01-17", outbound: [seg("2027-01-15T07:00:00", "2027-01-15T09:00:00")], inbound: [seg("2027-01-17T10:00:00", "2027-01-17T12:00:00")] });
    const v = checkSchedule(morning, { departAfter: "16:00", softConstraints: ["departAfter"] });
    expect(v.status).toBe("met");
    expect(v.softMisses).toHaveLength(1);
  });

  it("latest departure for a return deadline", () => {
    expect(latestDepartureFor("2027-06-30", 4)).toBe("2027-06-26");
    expect(latestDepartureFor("2027-06-30", undefined)).toBe("2027-06-29");
  });
});
