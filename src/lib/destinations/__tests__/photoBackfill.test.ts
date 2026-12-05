import { describe, expect, it } from "vitest";
import { backfillPhotos, destinationCodesByFrequency, photoHintsFromOffers, type PhotoResolver } from "../photoBackfill";
import type { DestinationPhoto, PhotoMap } from "../photos";

const photo = (code: string): DestinationPhoto => ({ src: `https://upload.wikimedia.org/wikipedia/commons/${code}.jpg`, alt: code, kind: "wikimedia" });

/** Fake resolver: `known` are cached, `findable` can be looked up; records what was asked. */
function fakeResolver(known: string[], findable: string[]) {
  const calls: Array<{ codes: string[]; limit: number }> = [];
  const mapOf = (codes: string[], have: Set<string>): PhotoMap => Object.fromEntries(codes.filter((c) => have.has(c)).map((c) => [c, photo(c)]));
  const cache = new Set(known);
  const looked = new Set<string>();
  const resolver: PhotoResolver = {
    cached: async (codes) => mapOf(codes, cache),
    pending: async (codes) => codes.filter((c) => !cache.has(c) && !looked.has(c)),
    resolve: async (codes, limit) => {
      calls.push({ codes, limit });
      const batch = codes.filter((c) => !cache.has(c) && !looked.has(c)).slice(0, limit);
      batch.forEach((c) => looked.add(c));
      batch.filter((c) => findable.includes(c)).forEach((c) => cache.add(c));
      return mapOf(codes, cache);
    },
  };
  return { resolver, calls };
}

describe("photo backfill without a scan", () => {
  it("orders destinations by how often they appear in the catalogue", () => {
    expect(destinationCodesByFrequency([{ destinationCode: "BKK" }, { destinationCode: "AGP" }, { destinationCode: "BKK" }, { destinationCode: "DEL" }])).toEqual(["BKK", "AGP", "DEL"]);
  });

  it("takes city and country hints from catalogue offers", () => {
    expect(photoHintsFromOffers([{ destinationCode: "PEK", city: "Beijing", country: "Čína" }])).toEqual({ PEK: { city: "Beijing", country: "Čína" } });
  });

  it("spends the lookup budget on destinations without a photo and reports what is still missing", async () => {
    const { resolver, calls } = fakeResolver(["AGP"], ["BKK", "DEL"]);
    const report = await backfillPhotos(["AGP", "BKK", "TBS", "DEL", "BKK"], resolver, { limit: 10 });
    expect(calls[0].codes).toEqual(["BKK", "TBS", "DEL", "AGP"]);
    expect(report).toEqual({ destinations: 4, withPhotoBefore: 1, withPhotoAfter: 3, stillMissing: ["TBS"], notLookedUp: [], rounds: 1 });
  });

  it("respects the lookup limit per round; further rounds (or a later run) continue", async () => {
    const { resolver } = fakeResolver([], ["BKK", "DEL", "HKT"]);
    const first = await backfillPhotos(["BKK", "DEL", "HKT"], resolver, { limit: 2 });
    expect(first).toMatchObject({ stillMissing: ["HKT"], notLookedUp: ["HKT"], rounds: 1 });
    expect((await backfillPhotos(["BKK", "DEL", "HKT"], resolver, { limit: 2 })).stillMissing).toEqual([]);

    let pauses = 0;
    const rounds = await backfillPhotos(["A", "B", "C", "D", "E"], fakeResolver([], ["A", "C", "E"]).resolver, { limit: 2, maxRounds: 5, pause: async () => void pauses++ });
    expect(rounds).toMatchObject({ withPhotoAfter: 3, stillMissing: ["B", "D"], notLookedUp: [], rounds: 3 });
    expect(pauses).toBe(2);
  });

  it("stops when a round makes no progress (rate limited) and leaves the rest for a later run", async () => {
    const stuck: PhotoResolver = { cached: async () => ({}), pending: async (codes) => codes, resolve: async () => ({}) };
    expect(await backfillPhotos(["BKK", "DEL"], stuck, { limit: 5, maxRounds: 4 })).toMatchObject({ rounds: 1, notLookedUp: ["BKK", "DEL"] });
  });
});
