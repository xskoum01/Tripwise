import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isAdminAvailable } from "@/lib/admin/access";
import { buildSearchRequest } from "@/lib/search/searchService";
import { DEFAULT_PREFERENCES, migratePreferences, searchDefaults, type Preferences } from "../model";

const custom: Preferences = {
  version: 2,
  defaultOrigins: ["BRQ", "KTW"],
  adults: 3,
  preferDirect: true,
  avoidEarlyFlights: true,
  baggage: "cabin",
  accommodation: "premium",
};

describe("migratePreferences", () => {
  it("keeps version 1 airports and adults and adds the new defaults", () => {
    expect(migratePreferences({ version: 1, defaultOrigins: ["OSR"], adults: 4 })).toEqual({ ...DEFAULT_PREFERENCES, defaultOrigins: ["OSR"], adults: 4 });
  });

  it("round-trips a version 2 value", () => {
    expect(migratePreferences(custom)).toEqual(custom);
  });

  it("repairs invalid fields instead of dropping the whole preferences", () => {
    const repaired = migratePreferences({ ...custom, baggage: "trunk", accommodation: "palace", preferDirect: "yes", adults: 42, defaultOrigins: ["XXX"] });
    expect(repaired).toEqual({ ...custom, baggage: "backpack", accommodation: "value", preferDirect: false, adults: 8, defaultOrigins: ["PRG", "VIE"] });
  });

  it("rejects unknown data", () => {
    expect(migratePreferences(null)).toBeUndefined();
    expect(migratePreferences("x")).toBeUndefined();
    expect(migratePreferences({ version: 3, defaultOrigins: ["PRG"], adults: 2 })).toBeUndefined();
    expect(migratePreferences({ version: 2, adults: 2 })).toBeUndefined();
  });
});

describe("searchDefaults", () => {
  it("defaults match the previous hard-coded search input", () => {
    expect(searchDefaults(DEFAULT_PREFERENCES)).toEqual({ origins: ["PRG", "VIE"], adults: 2, baggage: "backpack", avoidEarlyFlights: false, directOnlyFilter: false });
  });

  it("passes every preference into the search", () => {
    expect(searchDefaults(custom)).toEqual({ origins: ["BRQ", "KTW"], adults: 3, baggage: "cabin", avoidEarlyFlights: true, directOnlyFilter: true });
  });
});

describe("explicit input wins over preferences", () => {
  const base = (wish: string) => {
    const d = searchDefaults(custom);
    return { wish, origins: d.origins, adults: d.adults, baggage: d.baggage, avoidEarlyFlights: d.avoidEarlyFlights, weekendOnly: false, destinationMode: "any" as const, intent: "value" as const };
  };

  it("uses the preferred airports when the wish names none", () => {
    const request = buildSearchRequest(base("levně k moři v říjnu"));
    expect(request.origins).toEqual(["BRQ", "KTW"]);
    expect(request.baggage).toBe("cabin");
    expect(request.avoidEarlyFlights).toBe(true);
  });

  it("airports named in the wish replace the preferred ones", () => {
    expect(buildSearchRequest(base("z Prahy k moři v říjnu")).origins).toEqual(["PRG"]);
  });

  it("the advanced filter switched off overrides the direct-flight preference", () => {
    expect(buildSearchRequest({ ...base("k moři"), overrides: { directOnly: false } }).directOnly).toBe(false);
    expect(buildSearchRequest({ ...base("k moři"), overrides: { directOnly: true } }).directOnly).toBe(true);
  });
});

describe("administration access", () => {
  it("is available only in development", () => {
    expect(isAdminAvailable({ NODE_ENV: "development" })).toBe(true);
    expect(isAdminAvailable({ NODE_ENV: "production" })).toBe(false);
    expect(isAdminAvailable({ NODE_ENV: "test" })).toBe(false);
  });
});

describe("discovery stays independent of preferences", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : [path];
    });

  it("no discovery module reads user preferences", () => {
    const offenders = files(join(process.cwd(), "src/lib/discovery")).filter((file) => readFileSync(file, "utf8").includes("preferences/"));
    expect(offenders).toEqual([]);
  });
});
