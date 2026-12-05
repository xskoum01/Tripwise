import { describe, expect, it } from "vitest";
import { freshnessLabel } from "../presentation";
import type { CatalogueOffer } from "../types";

const NOW = new Date("2026-12-05T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const offer = (checkedHoursAgo: number, expiresAt = "2027-01-01T00:00:00Z") => ({ lastCheckedAt: hoursAgo(checkedHoursAgo), expiresAt }) as CatalogueOffer;

describe("freshness label", () => {
  it("always says when the price was checked, never a vague 'dlouho neověřeno'", () => {
    expect(freshnessLabel(offer(2), NOW)).toEqual({ freshness: "fresh", label: "ověřeno před 2 h" });
    expect(freshnessLabel(offer(9), NOW)).toEqual({ freshness: "fresh", label: "ověřeno před 9 h" });
    expect(freshnessLabel(offer(20), NOW)).toEqual({ freshness: "aging", label: "ověřeno před 20 h" });
    expect(freshnessLabel(offer(30), NOW)).toEqual({ freshness: "aging", label: "ověřeno včera" });
    // Old prices keep their warning colour (freshness "stale"), the text states the time.
    expect(freshnessLabel(offer(4 * 24), NOW)).toEqual({ freshness: "stale", label: "ověřeno před 4 dny" });
  });

  it("an expired offer says so, with the time of the last check", () => {
    expect(freshnessLabel(offer(5 * 24, hoursAgo(1)), NOW)).toEqual({ freshness: "expired", label: "Nabídka vypršela · ověřeno před 5 dny" });
  });

  it("no label contains 'dlouho'", () => {
    for (const h of [0, 1, 11, 13, 35, 37, 24 * 3, 24 * 30]) expect(freshnessLabel(offer(h), NOW).label.toLowerCase()).not.toContain("dlouho");
  });
});
