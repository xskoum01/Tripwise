import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTravelWish } from "../parseTravelWish";

/** Phase 4: departure timing is never read as a stay length. Today = Friday 2026-12-04. */
describe("Czech duration vs departure timing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T09:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("'na 14 nocí' is 14 nights; 'na 14 dní' covers 13 and 14 nights", () => {
    expect(parseTravelWish("Na 14 nocí k moři")).toMatchObject({ minNights: 14, maxNights: 14, durationSource: "explicit" });
    expect(parseTravelWish("Na 14 dní k moři")).toMatchObject({ minNights: 13, maxNights: 14, durationSource: "explicit" });
    expect(parseTravelWish("Na 3 dny do Vídně")).toMatchObject({ minNights: 2, maxNights: 2 });
  });

  it("'za 14 dní' / 'za dva týdny' is a departure about two weeks from now, not a length", () => {
    for (const wish of ["Za 14 dní k moři", "Za dva týdny do Říma"]) {
      const r = parseTravelWish(wish);
      expect(r.durationSource).not.toBe("explicit");
      expect(r).toMatchObject({ dateFrom: "2026-12-16", dateTo: "2026-12-20", datePrecision: "relative" });
    }
    expect(parseTravelWish("Za týden na víkend")).toMatchObject({ dateFrom: "2026-12-09", dateTo: "2026-12-13", durationSource: "weekend" });
  });

  it("'během následujících dvou týdnů' / 'v příštích 14 dnech' is a departure window from tomorrow", () => {
    for (const wish of ["Během následujících dvou týdnů kamkoli", "V příštích 14 dnech kamkoliv"]) {
      const r = parseTravelWish(wish);
      expect(r).toMatchObject({ dateFrom: "2026-12-05", dateTo: "2026-12-18", datePrecision: "relative" });
      expect(r.durationSource).not.toBe("explicit");
    }
  });

  it("'na dva týdny' stays a length; date phrases stay dates", () => {
    expect(parseTravelWish("Na dva týdny do Thajska")).toMatchObject({ minNights: 13, maxNights: 15 });
    expect(parseTravelWish("První týden v červnu k moři").datePrecision).toBe("week");
    expect(parseTravelWish("Za dva týdny na 5 nocí do Lisabonu")).toMatchObject({ minNights: 5, maxNights: 5, dateFrom: "2026-12-16" });
  });
});
