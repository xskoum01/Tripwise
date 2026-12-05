import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Photo lookups against stubbed Wikimedia responses (no network, temporary data dir). */

const COMMONS_THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Photo.jpg/1280px-Photo.jpg";

type Page = { qid: string; lead?: { file: string; width: number }; wikidata?: string[] };

/** Stubbed Wikipedia summary, Wikidata P18 and Commons responses; records each request. */
function wikimedia(pages: Record<string, Page>) {
  const calls: string[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const fetchStub = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.hostname === "cs.wikipedia.org") {
      const title = decodeURIComponent(url.pathname.split("/").pop() ?? "").replace(/_/g, " ");
      calls.push(`summary:${title}`);
      const page = pages[title];
      const lead = page?.lead ? { originalimage: { source: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/xy/${page.lead.file}/3840px-${page.lead.file}?utm_source=cs`, width: page.lead.width } } : {};
      return json({ title, wikibase_item: page?.qid, ...lead });
    }
    if (url.hostname === "www.wikidata.org") {
      const entity = url.searchParams.get("entity");
      calls.push(`wikidata:${entity}`);
      const page = Object.values(pages).find((p) => p.qid === entity);
      return json({ claims: { P18: (page?.wikidata ?? []).map((value) => ({ mainsnak: { datavalue: { value } } })) } });
    }
    calls.push(`commons:${url.searchParams.get("titles")}`);
    return json({ query: { pages: { "1": { imageinfo: [{ thumburl: COMMONS_THUMB, descriptionurl: "https://commons.wikimedia.org/wiki/File:Photo.jpg", width: 4000, extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "<a href='#'>Autor</a>" } } }] } } } });
  });
  return { fetchStub, calls };
}

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "tripwise-photos-"));
  vi.stubEnv("DISCOVERY_DATA_DIR", dir);
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe("destination photo lookup", () => {
  const PAGES: Record<string, Page> = {
    Bangkok: { qid: "Q1861", lead: { file: "Bangkok_Montage_2024.jpg", width: 1500 }, wikidata: ["Bangkok map.jpg", "Wat Phra Kaew (cropped).jpg"] },
    Dillí: { qid: "Q1353", lead: { file: "Lotus_Temple_-_New_Delhi.jpg", width: 1079 } },
    Phuket: { qid: "Q182565", lead: { file: "Phuket_collage.jpg", width: 1200 }, wikidata: [] },
  };

  it("uses the Wikidata image when the article leads with a collage, with licence and author from Commons", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos, pendingPhotoLookups } = await import("../photoService");

    const photos = await resolvePhotos(["BKK"], 5, { delayMs: 0 });
    expect(photos.BKK).toMatchObject({ src: COMMONS_THUMB, kind: "wikimedia", alt: "Bangkok, Thajsko", credit: { author: "Autor", license: "CC BY-SA 4.0" } });
    expect(calls).toEqual(["summary:Bangkok", "wikidata:Q1861", "commons:File:Wat Phra Kaew (cropped).jpg"]); // collage and map never reach Commons

    calls.length = 0;
    expect((await resolvePhotos(["DEL"], 5, { delayMs: 0 })).DEL?.src).toBe(COMMONS_THUMB);
    expect(calls).toEqual(["summary:Dillí", "commons:File:Lotus_Temple_-_New_Delhi.jpg"]); // a usable lead image is enough

    expect(await pendingPhotoLookups(["BKK", "DEL", "HKT"])).toEqual(["HKT"]);
  });

  it("caches a negative result when neither source has a usable photo (no retry on the next call)", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos, pendingPhotoLookups } = await import("../photoService");
    expect((await resolvePhotos(["HKT"], 5, { delayMs: 0 })).HKT).toBeUndefined();
    expect(calls).toEqual(["summary:Phuket", "wikidata:Q182565"]);
    expect(await pendingPhotoLookups(["HKT"])).toEqual([]);
    await resolvePhotos(["HKT"], 5, { delayMs: 0 });
    expect(calls).toHaveLength(2);
  });
});
