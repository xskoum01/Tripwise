import { describe, expect, it, vi } from "vitest";
import { destinationsFirst } from "@/lib/search/postProcessResults";
import { scoreItinerary } from "@/lib/search/scoring";
import { relaxedLengthWindow, searchTrips } from "@/lib/search/searchService";
import type { ItineraryOption, TravelSearchRequest } from "@/lib/search/types";

/**
 * Real-world recommendation review (Phase 4): defects found by reading what the
 * engine recommends for everyday wishes on the real catalogue.
 */

vi.mock("@/lib/weather/openMeteoService", () => ({ enrichWeather: async <T,>(trip: T) => trip }));

vi.mock("@/lib/discovery/repository", async () => {
  const { memoryStore, catalogueSnapshot } = await import("./replay");
  const { offer } = await import("@/lib/intelligence/__tests__/offerBuilder");
  const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
  const checked = new Date().toISOString();
  // Rome in the catalogue: 4, 2 and 8 nights — nothing for exactly 3.
  const rome = [
    offer({ origin: "PRG", dest: "CIA", depart: isoDay(40), nights: 4, price: 1338, lastCheckedAt: checked }),
    offer({ origin: "VIE", dest: "FCO", depart: isoDay(45), nights: 2, price: 1016, lastCheckedAt: checked }),
    offer({ origin: "PRG", dest: "CIA", depart: isoDay(50), nights: 8, price: 1031, lastCheckedAt: checked }),
    // A pricier fare variant of the same 4-night trip.
    offer({ origin: "PRG", dest: "CIA", depart: isoDay(40), nights: 4, price: 3184, lastCheckedAt: checked, airline: "ITA" }),
  ];
  const store = memoryStore({ ...catalogueSnapshot(), offers: rome });
  return { getCatalogueRepository: () => store };
});

vi.mock("@/lib/serpapi/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/serpapi/client")>();
  const { MemoryResponseCache } = await import("@/lib/serpapi/cache");
  const { emptyLedger } = await import("@/lib/serpapi/budget");
  const { getSerpApiConfig } = await import("@/lib/serpapi/config");
  const { memoryStore } = await import("./replay");
  const noNetwork = (async () => {
    throw new Error("no network in this test");
  }) as typeof fetch;
  // Daily limit 0: every paid request is blocked — the stored-catalogue fallback answers.
  const client = new actual.SerpApiClient({ ...getSerpApiConfig({ SERPAPI_DAILY_LIMIT: "0" } as unknown as NodeJS.ProcessEnv), apiKey: "test-only-not-a-key" }, memoryStore(emptyLedger()), new MemoryResponseCache(), noNetwork, () => new Date());
  return { ...actual, getSerpApiClient: () => client };
});

describe("relaxed stay length", () => {
  it("allows one night either way, never below one night", () => {
    expect(relaxedLengthWindow({ minNights: 3, maxNights: 3 })).toEqual({ minNights: 2, maxNights: 4 });
    expect(relaxedLengthWindow({ minNights: 1, maxNights: 2 })).toEqual({ minNights: 1, maxNights: 3 });
    expect(relaxedLengthWindow({})).toEqual({ minNights: undefined, maxNights: undefined });
  });

  it("'Řím na 3 noci' with live search blocked offers the nearest stored lengths as labelled relaxed results", async () => {
    const res = await searchTrips({ wish: "Řím na 3 noci" });
    expect(res.results).toHaveLength(0);
    const relaxed = res.relaxedResults.map((t) => [t.destinationAirportCode, t.nights]);
    expect(relaxed).toEqual(expect.arrayContaining([["CIA", 4], ["FCO", 2]]));
    expect(relaxed).not.toContainEqual(["CIA", 8]);
    expect(relaxed.filter(([code, nights]) => code === "CIA" && nights === 4)).toHaveLength(1);
    expect(res.relaxedResults.find((t) => t.destinationAirportCode === "CIA")?.priceCzk).toBe(1338);
    for (const trip of res.relaxedResults) expect(trip.relaxationReasons?.join(" ")).toMatch(/délka/);
  });
});

describe("recommendation reasons", () => {
  const base = {
    id: "t",
    provider: "ryanair-unofficial",
    origin: "PRG",
    destinationAirportCode: "KRK",
    destination: "Krakov",
    country: "Polsko",
    dates: { depart: "2027-01-15", return: "2027-01-18" },
    month: 1,
    nights: 3,
    totalPrice: 828,
    priceCzk: 828,
    currency: "CZK",
    direct: true,
    departureTime: "07:00",
    returnTime: "20:00",
    outboundSegments: [],
    inboundSegments: [],
    segments: [],
    weekendFit: 70,
    destinationValue: 70,
    reliability: 80,
  } as unknown as ItineraryOption;
  const request = { origins: ["PRG"], minNights: 2, maxNights: 4 } as unknown as TravelSearchRequest;

  it("a cold city is not recommended *because of* its temperature", () => {
    const explanation = scoreItinerary({ ...base, destinationMode: "cityBreak", expectedTemperatureC: 3 }, request).explanation ?? "";
    expect(explanation).not.toMatch(/3 °C/);
  });

  it("pleasant weather is a reason", () => {
    expect(scoreItinerary({ ...base, destinationMode: "cityBreak", expectedTemperatureC: 24 }, request).explanation).toMatch(/má příjemných 24 °C/);
  });

  it("a winter beach trip says it is outside the swimming season", () => {
    const explanation = scoreItinerary({ ...base, destinationAirportCode: "NAP", destination: "Neapol", destinationMode: "sea", expectedTemperatureC: 10 }, request).explanation ?? "";
    expect(explanation).toMatch(/je u moře/);
    expect(explanation).toMatch(/Mimo koupací sezónu \(kolem 10 °C\)/);
    expect(scoreItinerary({ ...base, destinationMode: "sea", expectedTemperatureC: 27 }, request).explanation).not.toMatch(/Mimo koupací/);
  });

  it("cost clauses read as one sentence (no '..' or '., ')", () => {
    const explanation = scoreItinerary({ ...base, totalTripEstimateCzk: 6428, tripCostEstimate: { accommodationEstimateCzk: 4200, originAccessCostCzk: 900 } as ItineraryOption["tripCostEstimate"] }, request).explanation ?? "";
    expect(explanation).toMatch(/celkový odhad výletu \(orientační\): 6428 Kč/);
    expect(explanation).not.toMatch(/\.\.|\., /);
  });
});

describe("result diversity", () => {
  const trip = (id: string, destination: string) => ({ id, destination, country: "X" }) as ItineraryOption;

  it("opens with one trip per destination city, then the other dates, keeping rank order", () => {
    const ranked = [trip("1", "Pafos"), trip("2", "Řím"), trip("3", "Řím"), trip("4", "Bergamo"), trip("5", "Pafos")];
    expect(destinationsFirst(ranked).map((t) => t.id)).toEqual(["1", "2", "4", "3", "5"]);
  });
});
