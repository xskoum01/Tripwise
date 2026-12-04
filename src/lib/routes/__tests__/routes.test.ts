import { describe, expect, it } from "vitest";
import catalogue from "@/lib/search/__tests__/fixtures/recorded/catalogue-snapshot.json";
import { allDestinationProfiles } from "@/lib/destinations/profiles";
import { offerIdFor } from "@/lib/discovery/offerId";
import { citySlug, parseTripSlug, placeSlug, publicTripId, searchPath, slugify, tripPath, tripSlug, withQuery } from "@/lib/routes";

describe("slugs", () => {
  it.each([
    ["Málaga", "malaga"],
    ["Praha", "prague"],
    ["Vídeň", "vienna"],
    ["Řím", "rome"],
    ["Ho Či Minovo Město", "ho-chi-minh-city"],
    ["Frankfurt nad Mohanem", "frankfurt"],
    ["Šarm aš-Šajch", "sharm-el-sheikh"],
    ["Jerez de la Frontera", "jerez-de-la-frontera"],
    ["Łódź", "lodz"],
    ["  St. Julian's!  ", "st-julian-s"],
  ])("%s → %s", (name, slug) => {
    expect(citySlug(name)).toBe(slug);
  });

  it("slugify is lowercase ASCII with single hyphens", () => {
    expect(slugify("  Gran   Canaria — Las Palmas ")).toBe("gran-canaria-las-palmas");
  });

  it("resolves airport codes through the existing metadata", () => {
    expect(placeSlug("PRG")).toBe("prague");
    expect(placeSlug("vie")).toBe("vienna");
    expect(placeSlug("BRQ")).toBe("brno");
    expect(placeSlug("KTW")).toBe("katowice");
    expect(placeSlug("FCO")).toBe("rome");
    expect(placeSlug("CIA")).toBe("rome");
    expect(placeSlug("AGP")).toBe("malaga");
    expect(placeSlug("PFO")).toBe("paphos");
  });

  it("falls back to the code for unknown airports — never an empty slug", () => {
    expect(placeSlug("QQZ")).toBe("qqz");
  });

  it("every known destination has a non-empty URL-safe slug", () => {
    for (const profile of allDestinationProfiles()) expect(placeSlug(profile.code)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe("public trip ids", () => {
  const id = "brq-agp-2027-01-18-2027-01-22-ryanair";

  it("is 8 hex characters and deterministic", () => {
    expect(publicTripId(id)).toMatch(/^[0-9a-f]{8}$/);
    expect(publicTripId(id)).toBe(publicTripId(`${id}`));
  });

  it("differs for a different airline, date or flight variant of the same route", () => {
    const ids = [id, "brq-agp-2027-01-18-2027-01-22-smartwings", "brq-agp-2027-01-19-2027-01-22-ryanair", `${id}-v1a2b3c`];
    expect(new Set(ids.map(publicTripId)).size).toBe(ids.length);
  });

  it("is unique across the recorded catalogue", () => {
    const ids = (catalogue as { offers: Array<{ id: string }> }).offers.map((offer) => offer.id);
    expect(ids.length).toBeGreaterThan(50);
    expect(new Set(ids.map(publicTripId)).size).toBe(new Set(ids).size);
  });

  it("is unique across a dense synthetic grid of routes, dates and airlines", () => {
    const origins = ["PRG", "VIE", "BRQ", "PED", "BTS", "OSR", "KTW"];
    const destinations = allDestinationProfiles().map((p) => p.code);
    const airlines = ["Ryanair", "Wizz Air", "Smartwings", "Lufthansa"];
    const ids = new Set<string>();
    for (const origin of origins)
      for (const destinationAirportCode of destinations.slice(0, 40))
        for (let day = 1; day <= 9; day++)
          for (const airline of airlines) ids.add(offerIdFor({ origin, destinationAirportCode, airline, dates: { depart: `2027-03-0${day}`, return: `2027-03-1${day}` } }));
    expect(ids.size).toBe(7 * 40 * 9 * 4);
    expect(new Set([...ids].map(publicTripId)).size).toBe(ids.size);
  });
});

describe("trip paths", () => {
  it("builds a readable canonical path without price, airline or provider id", () => {
    const path = tripPath("brq-agp-2027-01-18-2027-01-22-ryanair");
    expect(path).toMatch(/^\/trips\/malaga-from-brno-[0-9a-f]{8}$/);
    expect(path).not.toMatch(/ryanair|2027/);
    expect(tripPath("prg-fco-2027-02-01-2027-02-05-wizz-air")).toMatch(/^\/trips\/rome-from-prague-[0-9a-f]{8}$/);
    expect(tripPath("vie-pfo-2027-02-01-2027-02-05-ryanair")).toMatch(/^\/trips\/paphos-from-vienna-/);
  });

  it("stays stable for the same itinerary (price refresh keeps the internal id)", () => {
    expect(tripPath("prg-fco-2027-02-01-2027-02-05-wizz-air")).toBe(tripPath("prg-fco-2027-02-01-2027-02-05-wizz-air"));
  });

  it("round-trips through parseTripSlug", () => {
    const id = "vie-sgn-2027-04-01-2027-04-15-qatar-airways";
    const parsed = parseTripSlug(tripSlug(id));
    expect(parsed).toEqual({ publicId: publicTripId(id), route: tripSlug(id).replace(/-[0-9a-f]{8}$/, "") });
  });

  it("accepts a bare public id and rejects anything else", () => {
    expect(parseTripSlug("a8f29c41")?.publicId).toBe("a8f29c41");
    expect(parseTripSlug("malaga-from-brno")).toBeUndefined();
    expect(parseTripSlug("malaga-from-brno-a8f29c")).toBeUndefined();
    expect(parseTripSlug("brq-agp-2027-01-18-2027-01-22-ryanair")).toBeUndefined();
  });

  it("handles ids it cannot parse a route from", () => {
    expect(tripSlug("weird")).toMatch(/^trip-[0-9a-f]{8}$/);
  });
});

describe("other builders", () => {
  it("search path keeps the wish and saved-search id", () => {
    expect(searchPath()).toBe("/search");
    expect(searchPath({ q: "k moři v říjnu", saved: "s1" })).toBe("/search?q=k+mo%C5%99i+v+%C5%99%C3%ADjnu&saved=s1");
  });

  it("withQuery preserves repeated parameters", () => {
    expect(withQuery("/trips/x-a8f29c41", { ref: "share", tag: ["a", "b"], none: undefined })).toBe("/trips/x-a8f29c41?ref=share&tag=a&tag=b");
    expect(withQuery("/search", {})).toBe("/search");
  });
});
