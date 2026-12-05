import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Photo lookups against stubbed Wikimedia responses (no network, temporary data dir). */

const COMMONS_THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Photo.jpg/1280px-Photo.jpg";

type Page = { qid: string; lead?: { file: string; width: number }; wikidata?: string[] };

/** Commons files narrower than a usable photo. */
const NARROW = new Set(["File:Kuala Lumpur with Petronas Towers.jpg"]);

/** Stubbed Wikipedia summary, Wikidata P18 and Commons responses; records each request. */
function wikimedia(pages: Record<string, Page>) {
  const calls: string[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const fetchStub = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.hostname.endsWith(".wikipedia.org")) {
      const title = decodeURIComponent(url.pathname.split("/").pop() ?? "").replace(/_/g, " ");
      const lang = url.hostname.split(".")[0];
      calls.push(lang === "cs" ? `summary:${title}` : `summary-${lang}:${title}`);
      const page = pages[lang === "cs" ? title : `${lang}:${title}`];
      if (!page) return new Response("{}", { status: 404 });
      const lead = page?.lead ? { originalimage: { source: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/xy/${page.lead.file}/3840px-${page.lead.file}?utm_source=cs`, width: page.lead.width } } : {};
      return json({ title, wikibase_item: page?.qid, ...lead });
    }
    if (url.hostname === "www.wikidata.org") {
      const entity = url.searchParams.get("entity");
      calls.push(`wikidata:${entity}`);
      const page = Object.values(pages).find((p) => p.qid === entity);
      return json({ claims: { P18: (page?.wikidata ?? []).map((value) => ({ mainsnak: { datavalue: { value } } })) } });
    }
    const file = url.searchParams.get("titles") ?? "";
    calls.push(`commons:${file}`);
    return json({ query: { pages: { "1": { imageinfo: [{ thumburl: COMMONS_THUMB, descriptionurl: "https://commons.wikimedia.org/wiki/File:Photo.jpg", width: NARROW.has(file) ? 564 : 4000, extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "<a href='#'>Autor</a>" } } }] } } } });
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
    Bangkok: { qid: "Q1861", lead: { file: "Bangkok_Montage_2024.jpg", width: 1500 }, wikidata: ["Bangkok map.jpg", "KL_Composite2.jpg", "Wat Phra Kaew (cropped).jpg"] },
    Dillí: { qid: "Q1353", lead: { file: "Lotus_Temple_-_New_Delhi.jpg", width: 1079 } },
    Phuket: { qid: "Q182565", lead: { file: "Phuket_collage.jpg", width: 1200 }, wikidata: [] },
    Beijing: { qid: "Q956", lead: { file: "Skyline_of_Beijing.jpg", width: 6787 } },
    "en:Taipei City": { qid: "Q1867", wikidata: ["Taipei skyline.jpg"] },
    "Kuala Lumpur": { qid: "Q1865", lead: { file: "KL_Composite2.jpg", width: 1500 }, wikidata: ["Kuala Lumpur with Petronas Towers.jpg", "Kl-skyline-at-night-2022.jpg"] },
  };

  it("uses the Wikidata image when the article leads with a collage, with licence and author from Commons", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos, pendingPhotoLookups } = await import("../photoService");

    const photos = await resolvePhotos(["BKK"], 5, { delayMs: 0 });
    expect(photos.BKK).toMatchObject({ src: COMMONS_THUMB, kind: "wikimedia", alt: "Bangkok, Thajsko", credit: { author: "Autor", license: "CC BY-SA 4.0" } });
    expect(calls).toEqual(["summary:Bangkok", "wikidata:Q1861", "commons:File:Wat Phra Kaew (cropped).jpg"]); // collage, map and composite never reach Commons

    calls.length = 0;
    expect((await resolvePhotos(["DEL"], 5, { delayMs: 0 })).DEL?.src).toBe(COMMONS_THUMB);
    expect(calls).toEqual(["summary:Dillí", "commons:File:Lotus_Temple_-_New_Delhi.jpg"]); // a usable lead image is enough

    expect(await pendingPhotoLookups(["BKK", "DEL", "HKT"])).toEqual(["HKT"]);
  });

  it("names airports unknown to the registry from the catalogue hint; an article missing in Czech falls back to English", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos } = await import("../photoService");
    const hints = { PEK: { city: "Beijing", country: "Čína" }, TPE: { city: "Taipei City", country: "Tchaj-wan" } };
    const photos = await resolvePhotos(["PEK", "TPE"], 5, { delayMs: 0, hints });
    expect(photos.PEK?.alt).toBe("Beijing, Čína");
    expect(photos.TPE?.src).toBe(COMMONS_THUMB);
    expect(calls).toEqual(["summary:Beijing", "commons:File:Skyline_of_Beijing.jpg", "summary:Taipei City", "summary-en:Taipei City", "wikidata:Q1867", "commons:File:Taipei skyline.jpg"]);
  });

  it("tries the next Wikidata image when the first is too narrow", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos } = await import("../photoService");
    expect((await resolvePhotos(["KUL"], 5, { delayMs: 0, hints: { KUL: { city: "Kuala Lumpur", country: "Malajsie" } } })).KUL?.src).toBe(COMMONS_THUMB);
    expect(calls.slice(-2)).toEqual(["commons:File:Kuala Lumpur with Petronas Towers.jpg", "commons:File:Kl-skyline-at-night-2022.jpg"]);
  });

  it("without a name an unknown airport is not looked up (and costs no request)", async () => {
    const { fetchStub, calls } = wikimedia(PAGES);
    vi.stubGlobal("fetch", fetchStub);
    const { resolvePhotos } = await import("../photoService");
    expect((await resolvePhotos(["ZZQ"], 5, { delayMs: 0 })).ZZQ).toBeUndefined();
    expect(calls).toEqual([]);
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

    // After the lookup improved, an explicit retry asks again — but only for results older than the cutoff.
    const cutoff = new Date(Date.now() + 1000).toISOString();
    expect(await pendingPhotoLookups(["HKT"], { retryNegativeBefore: cutoff })).toEqual(["HKT"]);
    await resolvePhotos(["HKT"], 5, { delayMs: 0, retryNegativeBefore: cutoff });
    expect(calls).toHaveLength(4);
    expect(await pendingPhotoLookups(["HKT"], { retryNegativeBefore: new Date(0).toISOString() })).toEqual([]);
  });
});
