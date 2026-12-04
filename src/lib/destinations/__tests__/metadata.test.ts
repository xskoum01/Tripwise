import { describe, expect, it } from "vitest";
import data from "@/lib/discovery/__tests__/fixtures/catalogue-2026-12-04.json";
import { getDestinationModes } from "@/lib/search/destinations";
import { getDestinationProfile } from "../profiles";

type Offer = { destinationCode: string; country: string };
const HOME = new Set(["PRG", "VIE", "BTS", "BRQ", "OSR", "PED", "KTW"]);

describe("destination metadata (real catalogue 2026-12-04)", () => {
  it("SUF, TPS and BFS have categories, coordinates and search modes", () => {
    expect(getDestinationProfile("SUF")).toMatchObject({ city: "Lamezia Terme", country: "Itálie", categories: expect.arrayContaining(["sea"]) });
    expect(getDestinationProfile("TPS")).toMatchObject({ city: "Trapani", categories: expect.arrayContaining(["sea"]) });
    expect(getDestinationProfile("BFS")).toMatchObject({ city: "Belfast", categories: ["city"] });
    for (const code of ["SUF", "TPS", "BFS"]) {
      expect(getDestinationProfile(code).coords).toBeDefined();
      expect(getDestinationModes(code).length).toBeGreaterThan(0);
    }
  });

  it("every destination in the real catalogue has coordinates, categories and search modes", () => {
    const missing = [...new Set((data as { offers: Offer[] }).offers.filter((o) => !HOME.has(o.destinationCode)).map((o) => o.destinationCode))].filter((code) => {
      const p = getDestinationProfile(code);
      return !p.coords || p.categories.length === 0 || getDestinationModes(code).length === 0;
    });
    expect(missing).toEqual([]);
  });
});
