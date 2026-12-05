import { describe, expect, it, vi } from "vitest";
import type { TravelpayoutsPriceSource } from "@/lib/travelpayouts/client";
import { TravelpayoutsError } from "@/lib/travelpayouts/client";
import { normalizeTravelpayoutsTicket } from "@/lib/travelpayouts/normalize";
import type { TravelpayoutsTicket } from "@/lib/travelpayouts/types";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { catalogueIsEnough, supplementaryCatalogueResult } from "@/lib/search/searchService";
import type { ItineraryOption } from "@/lib/search/types";
import { emptyCatalogue, mergeItineraries } from "../catalogue";
import { offerFromItinerary } from "../offerFactory";
import type { CatalogueRepository } from "../repository";
import { ScanInProgressError, ScanTooSoonError } from "../scanner";
import { travelpayoutsAdmission } from "../sourcePolicy";
import { runSupplement } from "../supplement";
import { discoveryMonths, selectDiverse, TravelpayoutsDiscoverySupplement } from "../supplements/travelpayoutsSupplement";
import type { CatalogueOffer, CatalogueState } from "../types";

const NOW = new Date("2026-12-05T10:00:00Z");
const config = { maxAgeHours: 72, discovery: { enabled: true, months: 3, perOrigin: 20, perDestination: 2, cooldownMinutes: 360 } };
const noSleep = async () => undefined;

function memoryRepository(initial: CatalogueState = emptyCatalogue()): CatalogueRepository & { state: () => CatalogueState } {
  let state = initial;
  return {
    read: async () => state,
    update: async (fn) => {
      state = await fn(state);
      return state;
    },
    state: () => state,
  } as CatalogueRepository & { state: () => CatalogueState };
}

/** A ticket found on 4. 12. (fresh at NOW) for a given destination/date/price. */
function ticket(dest: string, depart: string, price: number, found = "04122026", origin = "PRG"): TravelpayoutsTicket {
  return {
    origin,
    origin_airport: origin,
    destination: dest,
    destination_airport: dest,
    price,
    airline: "W6",
    departure_at: `${depart}T10:00:00+01:00`,
    return_at: `${depart.slice(0, 8)}${String(Number(depart.slice(8, 10)) + 3).padStart(2, "0")}T12:00:00+01:00`,
    transfers: 0,
    return_transfers: 0,
    link: `/search/PRG?search_date=${found}`,
  };
}

describe("Travelpayouts discovery profile", () => {
  it("plans the current and following months", () => {
    expect(discoveryMonths(NOW, 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(discoveryMonths(new Date("2026-12-31T23:00:00Z"), 2)).toEqual(["2026-12", "2027-01"]);
  });

  it("selects diverse destinations first, then second dates, within the cap", () => {
    const normalized = [
      ticket("BCN", "2027-01-10", 900),
      ticket("BCN", "2027-01-12", 950),
      ticket("BCN", "2027-01-14", 990),
      ticket("LIS", "2027-01-10", 2000),
      ticket("ATH", "2027-01-11", 1500),
    ].map(normalize);
    const picked = selectDiverse(normalized, 2, 4);
    expect(picked.map((t) => `${t.destinationAirportCode}${t.dates.depart.slice(8)}`)).toEqual(["BCN10", "ATH11", "LIS10", "BCN12"]);
  });

  it("asks once per airport and month, keeps only fresh, known-time, bookable-ahead tickets", async () => {
    const pricesForDates = vi.fn<TravelpayoutsPriceSource["pricesForDates"]>(async ({ origin, departureAt }) => ({
      currency: "CZK",
      tickets:
        departureAt === "2027-01"
          ? [ticket("BCN", "2027-01-10", 900, "04122026", origin), ticket("LIS", "2027-01-12", 1200, "28112026", origin), { ...ticket("ATH", "2027-01-14", 1300, "04122026", origin), link: "/search/PRG" }]
          : departureAt === "2026-12"
            ? [ticket("OPO", "2026-12-06", 800, "04122026", origin)] // departs tomorrow → too soon
            : [],
    }));
    const supplement = new TravelpayoutsDiscoverySupplement({ pricesForDates }, config, { origins: ["PRG", "BTS"], sleep: noSleep });
    const batch = await supplement.collect(NOW);
    expect(pricesForDates).toHaveBeenCalledTimes(6);
    expect(pricesForDates).toHaveBeenCalledWith(expect.objectContaining({ origin: "BTS", departureAt: "2027-02", oneWay: false }));
    expect(batch.requests).toBe(6);
    // Each origin keeps BCN (fresh); LIS is 7 days old, ATH has no observation time (stale ×2 per origin); OPO departs too soon.
    expect(batch.itineraries.map((t) => `${t.origin}-${t.destinationAirportCode}`)).toEqual(["PRG-BCN", "BTS-BCN"]);
    expect(batch.stale).toBe(4);
    expect(batch.received).toBe(8);
  });

  it("records a failing request without aborting the run", async () => {
    const pricesForDates = vi.fn<TravelpayoutsPriceSource["pricesForDates"]>(async ({ departureAt }) => {
      if (departureAt === "2027-01") throw new TravelpayoutsError("Travelpayouts neodpověděl včas.", "timeout");
      return { currency: "CZK", tickets: [ticket("BCN", "2027-02-10", 900)] };
    });
    const batch = await new TravelpayoutsDiscoverySupplement({ pricesForDates }, config, { origins: ["PRG", "BTS"], sleep: noSleep }).collect(NOW);
    expect(pricesForDates).toHaveBeenCalledTimes(6);
    expect(batch.errors).toEqual(["PRG 2027-01: Travelpayouts neodpověděl včas.", "BTS 2027-01: Travelpayouts neodpověděl včas."]);
    expect(batch.itineraries).toHaveLength(2);
  });

  it("stops at a rejected token or an exhausted rate limit, keeping what it already has", async () => {
    for (const code of ["auth", "rate_limit"] as const) {
      const pricesForDates = vi.fn<TravelpayoutsPriceSource["pricesForDates"]>(async ({ departureAt }) => {
        if (departureAt === "2027-01") throw new TravelpayoutsError(`Travelpayouts ${code}.`, code);
        return { currency: "CZK", tickets: [ticket("BCN", "2027-02-10", 900)] };
      });
      const batch = await new TravelpayoutsDiscoverySupplement({ pricesForDates }, config, { origins: ["PRG", "BTS"], sleep: noSleep }).collect(NOW);
      expect(pricesForDates).toHaveBeenCalledTimes(2);
      expect(batch.requests).toBe(2);
      expect(batch.errors).toEqual([`PRG 2027-01: Travelpayouts ${code}.`]);
      expect(batch.itineraries).toHaveLength(1);
    }
  });
});

function normalize(t: TravelpayoutsTicket): ItineraryOption {
  return normalizeCurrency(normalizeTravelpayoutsTicket(t, { requestedOrigin: "PRG", currency: "CZK", now: NOW }) as ItineraryOption);
}

describe("supplement run", () => {
  const fakeSupplement = (itineraries: ItineraryOption[]) => ({ id: "travelpayouts" as const, label: "TP", collect: vi.fn(async () => ({ itineraries, requests: 3, received: itineraries.length, stale: 0, errors: [] })) });
  const fresh = [ticket("BCN", "2027-01-10", 900), ticket("SJJ", "2027-01-12", 1100)].map(normalize);
  const deps = { enrich: async (t: ItineraryOption) => normalizeCurrency(t), ttlHours: 72, cooldownMinutes: 360, staleLockMinutes: 15, now: () => NOW };

  it("merges allowed offers, counts new destinations and stores the run", async () => {
    const repo = memoryRepository();
    const summary = await runSupplement({ ...deps, repository: repo, supplement: fakeSupplement(fresh), admit: travelpayoutsAdmission({ catalogueEnabled: true }) });
    expect(summary).toMatchObject({ status: "ok", requests: 3, kept: 2, added: 2, updated: 0, newDestinations: 2 });
    expect(repo.state().offers.map((o) => o.source.provider)).toEqual(["travelpayouts", "travelpayouts"]);
    expect(repo.state().supplementRuns?.travelpayouts?.added).toBe(2);
  });

  it("stores nothing when catalogue storage is not allowed", async () => {
    const repo = memoryRepository();
    const summary = await runSupplement({ ...deps, repository: repo, supplement: fakeSupplement(fresh), admit: travelpayoutsAdmission({ catalogueEnabled: false }) });
    expect(summary.added).toBe(0);
    expect(repo.state().offers).toEqual([]);
  });

  it("respects the cooldown (not after a failed run) and never runs during a scan", async () => {
    const recent = memoryRepository({ ...emptyCatalogue(), supplementRuns: { travelpayouts: { id: "travelpayouts", startedAt: "2026-12-05T08:00:00Z", finishedAt: "2026-12-05T08:00:30Z", status: "ok", requests: 21, received: 0, stale: 0, kept: 0, added: 0, updated: 0, newDestinations: 0, errors: [] } } });
    await expect(runSupplement({ ...deps, repository: recent, supplement: fakeSupplement(fresh), admit: travelpayoutsAdmission({ catalogueEnabled: true }) })).rejects.toBeInstanceOf(ScanTooSoonError);
    const failed = memoryRepository({ ...emptyCatalogue(), supplementRuns: { travelpayouts: { ...recent.state().supplementRuns!.travelpayouts!, status: "failed", requests: 1, errors: ["PRG 2026-12: Travelpayouts odmítl token (HTTP 401)."] } } });
    await expect(runSupplement({ ...deps, repository: failed, supplement: fakeSupplement(fresh), admit: travelpayoutsAdmission({ catalogueEnabled: true }) })).resolves.toMatchObject({ status: "ok", added: 2 });
    const scanning = memoryRepository({ ...emptyCatalogue(), scanLock: { startedAt: "2026-12-05T09:55:00Z" } });
    const supplement = fakeSupplement(fresh);
    await expect(runSupplement({ ...deps, repository: scanning, supplement, admit: travelpayoutsAdmission({ catalogueEnabled: true }) })).rejects.toBeInstanceOf(ScanInProgressError);
    expect(supplement.collect).not.toHaveBeenCalled();
  });
});

describe("supplementary offers in search routing", () => {
  const opts = { now: NOW, source: "scan" as const, ttlHours: 72 };
  const tpOffers: CatalogueOffer[] = Array.from({ length: 8 }, (_, i) => offerFromItinerary(normalize(ticket("BCN", `2027-01-1${i}`, 900 + i)), opts));
  const primary = mergeItineraries(emptyCatalogue(), [{ ...normalize(ticket("LIS", "2027-01-10", 1500)), provider: "serpapi-explore" }], { ...opts, admit: () => true }).state.offers;

  it("never lets cached Travelpayouts offers skip the SerpApi search", () => {
    expect(catalogueIsEnough(tpOffers, "flexible")).toBe(false);
    expect(catalogueIsEnough([...tpOffers, ...primary], "flexible")).toBe(false);
  });

  it("adds matching stored Travelpayouts offers next to a flexible SerpApi answer, cheapest first and capped", () => {
    const result = supplementaryCatalogueResult([...primary, ...tpOffers], "flexible");
    expect(result?.provider).toBe("tripwise-catalogue");
    expect(result?.results.every((t) => t.provider === "travelpayouts")).toBe(true);
    expect(result?.results[0].priceCzk).toBe(900);
    expect(supplementaryCatalogueResult(tpOffers, "specific")).toBeUndefined();
    expect(supplementaryCatalogueResult(primary, "flexible")).toBeUndefined();
  });
});
