import { describe, expect, it } from "vitest";
import { offerFromItinerary } from "@/lib/discovery/offerFactory";
import { cardNotesById, noteLinesFor } from "../cardNotes";
import type { ItineraryOption } from "../types";

const trip = (over: Partial<ItineraryOption>) =>
  ({ origin: "PRG", destinationAirportCode: "NAP", destination: "Neapol", country: "Itálie", dates: { depart: "2027-01-29", return: "2027-01-31" }, nights: 2, airline: "Ryanair", priceCzk: 1599, totalPrice: 1599, currency: "CZK", provider: "serpapi-explore", ...over }) as ItineraryOption;

describe("result card notes", () => {
  it("lists schedule notes and the reason a relaxed result is only an alternative", () => {
    expect(noteLinesFor({ scheduleNotes: ["odlet po 15:00: časy letu zatím neznáme — ověř u aerolinky"], relaxationReasons: ["je delší než požadovaná délka"] })).toEqual([
      "odlet po 15:00: časy letu zatím neznáme — ověř u aerolinky",
      "Alternativa: je delší než požadovaná délka.",
    ]);
    expect(noteLinesFor({})).toEqual([]);
  });

  it("keys notes by the catalogue offer id the card renders", () => {
    const withNote = trip({ scheduleNotes: ["přílet domů ještě týž den: časy letu zatím neznáme — ověř u aerolinky"] });
    const notes = cardNotesById([withNote, trip({ destinationAirportCode: "BCN" })]);
    const offer = offerFromItinerary(withNote, { now: new Date("2026-12-04T12:00:00Z"), source: "search", ttlHours: 72 });
    expect(Object.keys(notes)).toEqual([offer.id]);
    expect(notes[offer.id]).toHaveLength(1);
  });
});
