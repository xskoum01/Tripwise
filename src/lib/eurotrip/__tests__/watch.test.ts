import { describe, expect, it } from "vitest";
import { runWatchCheck } from "@/lib/watch/matching";
import { EMPTY_WATCH_STATE } from "@/lib/watch/model";
import { addRule } from "@/lib/watch/state";
import { coordinateLookup } from "../geo";
import { buildItinerary } from "../itinerary";
import { eurotripSnapshot, eurotripWatchDraft } from "../watchDraft";
import { leg, TEST_NOW } from "./fixtureProvider";

const itinerary = () => buildItinerary([leg("PRG", "BCN", "2027-03-05", 1290), leg("BCN", "MXP", "2027-03-10", 390), leg("MXP", "PRG", "2027-03-15", 609)], coordinateLookup());

describe("Eurotrip watch rule", () => {
  it("builds a eurotrip-kind draft for the exact itinerary", () => {
    const trip = itinerary();
    const draft = eurotripWatchDraft(trip, 2);
    expect(draft.kind).toBe("eurotrip");
    if (draft.kind !== "eurotrip") return;
    expect(draft.eurotrip.eurotripId).toBe(trip.id);
    expect(draft.baselinePriceCzk).toBe(2289);
    expect(draft.criteria.origins).toEqual(["PRG"]);
    expect(draft.criteria.returnAirports).toEqual(["PRG"]);
    expect(draft.criteria.dates).toEqual({ mode: "exact", departDate: "2027-03-05", returnDate: "2027-03-15" });
    expect(draft.criteria.passengers).toBe(2);
    expect(draft.source).toEqual({ type: "trip-detail", ref: trip.id });
  });

  it("raises a price-drop event when a cheaper snapshot of the same trip is handed to the watchlist", () => {
    const trip = itinerary();
    const { state } = addRule(EMPTY_WATCH_STATE, eurotripWatchDraft(trip, 1), TEST_NOW);
    const cheaper = { ...eurotripSnapshot(trip, TEST_NOW.toISOString()), priceCzk: 1800 };
    const result = runWatchCheck({ state, offers: [], eurotrips: [cheaper], now: TEST_NOW });
    expect(result.newEvents.map((e) => e.kind)).toContain("price-drop");
  });
});
