import type { CatalogueOffer } from "@/lib/discovery/types";
import type { PriceLabelKind } from "@/lib/intelligence/priceEvidence";
import type { AlternativeKind } from "@/lib/intelligence/tripAlternatives";
import { obs, offer, routeDates } from "../offerBuilder";

/**
 * Opportunity benchmark datasets (synthetic, deterministic — no real
 * availability is claimed). Thresholds in lib/intelligence were fixed from the
 * real catalogue before these cases were written. `heldOut` cases were written
 * afterwards and never used to adjust anything: a held-out failure is reported,
 * not tuned away.
 */

export type PriceCase = {
  id: string;
  dataset: "price";
  description: string;
  heldOut?: boolean;
  target: CatalogueOffer;
  pool: CatalogueOffer[];
  /** Expected strongest label, or "none" when the evidence must not support one. */
  expect: PriceLabelKind | "none";
};

const p = (c: Omit<PriceCase, "dataset">): PriceCase => ({ dataset: "price", ...c });

// ── Price intelligence ───────────────────────────────────────────────────────

const mxp = offer({ origin: "PRG", dest: "MXP", depart: "2027-01-20", price: 900 });
const alc = offer({ origin: "PED", dest: "ALC", depart: "2027-01-20", price: 1200 });
const lowAlc = offer({ origin: "PED", dest: "ALC", depart: "2027-01-20", price: 1300 });
const cmb = offer({ origin: "VIE", dest: "CMB", depart: "2027-02-10", nights: 14, price: 10000, direct: false });
const itinerary = offer({ origin: "PRG", dest: "BCN", depart: "2027-03-05", price: 1300, history: [obs("2026-12-02T08:00:00Z", 1500), obs("2026-12-03T08:00:00Z", 1450), obs("2026-12-04T09:00:00Z", 1300)] });
const upgraded = offer({
  origin: "PRG",
  dest: "BCN",
  depart: "2027-03-12",
  price: 1100,
  provider: "serpapi-flights",
  history: [obs("2026-12-02T08:00:00Z", 1500, "serpapi-explore"), obs("2026-12-03T08:00:00Z", 1500, "serpapi-explore"), obs("2026-12-04T09:00:00Z", 1100, "serpapi-flights")],
});
const cached = offer({ origin: "PRG", dest: "KRK", depart: "2027-01-15", price: 700, history: [obs("2026-12-04T03:00:00Z", 900), obs("2026-12-04T05:00:00Z", 900), obs("2026-12-04T07:00:00Z", 900), obs("2026-12-04T09:00:00Z", 700)] });

export const PRICE_CASES: PriceCase[] = [
  p({ id: "P1", description: "Ordinary cheap flight: Praha → Milán 900 Kč among dates at 850–1 000 Kč", target: mxp, pool: [mxp, ...routeDates({ origin: "PRG", dest: "MXP", depart: "2027-01-20" }, [850, 880, 940, 960, 990, 1000])], expect: "none" }),
  p({ id: "P2", description: "Exceptional observed route price: Pardubice → Alicante 1 200 Kč vs. 8 other dates 2 200–2 900 Kč", target: alc, pool: [alc, ...routeDates({ origin: "PED", dest: "ALC", depart: "2027-01-20" }, [2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900])], expect: "exceptional" }),
  p({ id: "P3", description: "Sparse history: much cheaper, but only two other dates on the route", target: lowAlc, pool: [lowAlc, ...routeDates({ origin: "PED", dest: "ALC", depart: "2027-01-20" }, [2500, 2700])], expect: "none" }),
  p({
    id: "P4",
    description: "Repeated cached observations: one other trip observed six times must not count as six references",
    target: cached,
    pool: [cached, ...Array.from({ length: 6 }, () => offer({ origin: "PRG", dest: "KRK", depart: "2027-01-18", price: 1100 }))],
    expect: "none",
  }),
  p({
    id: "P5",
    description: "Different passenger counts: per-person prices are compared — the target's 2-person total (3 600 Kč) would hide that it is the cheapest",
    target: { ...offer({ origin: "PRG", dest: "LIS", depart: "2027-02-01", price: 1800 }), originalPrice: { amount: 3600, currency: "CZK", passengers: 2 } },
    pool: routeDates({ origin: "PRG", dest: "LIS", depart: "2027-02-01" }, [3400, 3500, 3600, 3700, 3800]).map((o) => ({ ...o, originalPrice: { amount: o.priceCzk, currency: "CZK", passengers: 1 } })),
    expect: "route-low",
  }),
  p({
    id: "P6",
    description: "Different baggage products: a basic fare is not compared with fares including checked baggage",
    target: offer({ origin: "PRG", dest: "AGP", depart: "2027-02-01", price: 1500 }),
    pool: routeDates({ origin: "PRG", dest: "AGP", depart: "2027-02-01", baggage: ["checked bag 23 kg"] }, [2600, 2700, 2800, 2900, 3000, 3100]),
    expect: "none",
  }),
  p({
    id: "P7",
    description: "Different travel dates: a July fare is not 'below the usual price' of January fares",
    target: offer({ origin: "PRG", dest: "BCN", depart: "2027-07-10", price: 2500 }),
    pool: routeDates({ origin: "PRG", dest: "BCN", depart: "2027-01-10" }, [900, 1000, 1100, 1200, 1300, 1400]),
    expect: "none",
  }),
  p({
    id: "P8",
    description: "Misleading apparent price decrease: an indicative Explore price later upgraded to a Google Flights itinerary is not a drop",
    target: upgraded,
    pool: [upgraded],
    expect: "none",
  }),
  p({ id: "P9", description: "Genuine same-itinerary decrease on three checks over two days", target: itinerary, pool: [itinerary], expect: "itinerary-low" }),
  p({
    id: "P10",
    description: "Stale price: a strong deal last checked 3 days ago is shown without a label",
    target: offer({ origin: "PED", dest: "ALC", depart: "2027-01-22", price: 1200, lastCheckedAt: "2026-12-01T09:00:00Z" }),
    pool: routeDates({ origin: "PED", dest: "ALC", depart: "2027-01-22" }, [2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900]),
    expect: "none",
  }),
  p({
    id: "P11",
    description: "Region fallback: one PED → ALC date, but 9 comparable dates to Alicante from PRG/VIE/KTW/BRQ",
    target: offer({ origin: "PED", dest: "ALC", depart: "2027-02-03", price: 1200 }),
    pool: [
      ...routeDates({ origin: "PRG", dest: "ALC", depart: "2027-02-03" }, [2400, 2500, 2600]),
      ...routeDates({ origin: "VIE", dest: "ALC", depart: "2027-02-03" }, [2100, 2300]),
      ...routeDates({ origin: "KTW", dest: "ALC", depart: "2027-02-03" }, [2000, 2200]),
      ...routeDates({ origin: "BRQ", dest: "ALC", depart: "2027-02-03" }, [2500, 2700]),
    ],
    expect: "region-value",
  }),
  p({
    id: "P12",
    description: "Outlier in the reference (junk 105 000 Kč fare) does not move the median",
    target: offer({ origin: "PRG", dest: "LIS", depart: "2027-03-01", price: 1400 }),
    pool: routeDates({ origin: "PRG", dest: "LIS", depart: "2027-03-01" }, [2000, 2100, 2200, 2300, 105000]),
    expect: "route-low",
  }),
  p({ id: "P13", description: "Long-haul: Vídeň → Kolombo 10 000 Kč with no comparable observations — current price only", target: cmb, pool: [cmb], expect: "none" }),
  // Held-out (written after the thresholds were fixed; never tuned on).
  p({ id: "H1", heldOut: true, description: "Below usual: 1 500 Kč vs. 6 dates 1 900–2 400 Kč, but one other date at 1 450 Kč", target: offer({ origin: "VIE", dest: "BCN", depart: "2027-02-14", price: 1500 }), pool: routeDates({ origin: "VIE", dest: "BCN", depart: "2027-02-14" }, [1900, 2000, 2100, 2200, 2400, 1450]), expect: "below-usual" }),
  p({ id: "H2", heldOut: true, description: "Cheapest by 20 Kč inside a tight cluster is not advertised", target: offer({ origin: "KTW", dest: "BGY", depart: "2027-01-12", price: 980 }), pool: routeDates({ origin: "KTW", dest: "BGY", depart: "2027-01-12" }, [1000, 1010, 1020, 1030, 1040]), expect: "none" }),
  p({ id: "H3", heldOut: true, description: "Direct offer is not compared with connecting offers", target: offer({ origin: "PRG", dest: "LIS", depart: "2027-04-01", price: 2500 }), pool: routeDates({ origin: "PRG", dest: "LIS", depart: "2027-04-01", direct: false }, [3500, 3600, 3700, 3800, 3900, 4000]), expect: "none" }),
  p({ id: "H4", heldOut: true, description: "Cross-season route-low: the cheapest of 6 dates recorded across seasons is stated as a plain fact", target: offer({ origin: "PRG", dest: "AGP", depart: "2027-05-20", price: 1600 }), pool: routeDates({ origin: "PRG", dest: "AGP", depart: "2027-02-20" }, [2600, 2700, 2900, 3000, 3200, 3400], 6), expect: "route-low" }),
  p({ id: "H5", heldOut: true, description: "Itinerary checked three times on the same day is not a history", target: offer({ origin: "PRG", dest: "FCO", depart: "2027-02-01", price: 1000, history: [obs("2026-12-04T05:00:00Z", 1300), obs("2026-12-04T07:00:00Z", 1200), obs("2026-12-04T09:00:00Z", 1000)] }), pool: [], expect: "none" }),
];

// ── Travel practicality & date intelligence (trip detail alternatives) ───────

export type AlternativeCase = {
  id: string;
  dataset: "practicality" | "date" | "airport";
  description: string;
  heldOut?: boolean;
  selected: CatalogueOffer;
  candidates: CatalogueOffer[];
  allowedOrigins?: string[];
  /** Kinds that must be suggested, and kinds that must not be. */
  expect: AlternativeKind[];
  forbid?: AlternativeKind[];
};

const night = { out: "20:30", arr: "23:55", back: "06:10", backArr: "08:20" };
const day = { out: "08:00", arr: "10:20", back: "19:00", backArr: "21:20" };
const a = (c: Omit<AlternativeCase, "candidates"> & { candidates: CatalogueOffer[] }): AlternativeCase => c;

const lateA = offer({ origin: "PRG", dest: "BCN", depart: "2027-03-05", nights: 2, price: 1000, times: night });
const sameDayBetter = offer({ origin: "PRG", dest: "BCN", depart: "2027-03-06", nights: 2, price: 1250, times: day });
const connecting = offer({ origin: "PRG", dest: "LIS", depart: "2027-03-10", nights: 5, price: 2400, direct: false, times: day });
const directLis = offer({ origin: "PRG", dest: "LIS", depart: "2027-03-11", nights: 5, price: 2600, times: day });
const fiveNights = offer({ origin: "VIE", dest: "AGP", depart: "2027-04-10", nights: 5, price: 1800 });
const sevenNights = offer({ origin: "VIE", dest: "AGP", depart: "2027-04-10", nights: 7, price: 1850 });
const sunday = offer({ origin: "PRG", dest: "FCO", depart: "2027-02-12", nights: 3, price: 2200 });
const monday = offer({ origin: "PRG", dest: "FCO", depart: "2027-02-13", nights: 3, price: 1400 });
const prgAlc = offer({ origin: "PRG", dest: "ALC", depart: "2027-01-08", nights: 7, price: 4300 });
const pedAlc = offer({ origin: "PED", dest: "ALC", depart: "2027-01-08", nights: 7, price: 1325 });
const vieCheap = offer({ origin: "VIE", dest: "BCN", depart: "2027-05-01", nights: 4, price: 1500 });
const prgBcn = offer({ origin: "PRG", dest: "BCN", depart: "2027-05-01", nights: 4, price: 1900 });

export const ALTERNATIVE_CASES: AlternativeCase[] = [
  a({ id: "T1", dataset: "practicality", description: "Late arrival + early departure (2 nights) vs. day flights for 250 Kč more", selected: lateA, candidates: [lateA, sameDayBetter], expect: ["better-times"] }),
  a({ id: "T2", dataset: "practicality", description: "Connecting flight vs. direct flight for 200 Kč more", selected: connecting, candidates: [connecting, directLis], expect: ["direct"] }),
  a({ id: "T3", dataset: "practicality", description: "Good times already: no alternative is invented", selected: sameDayBetter, candidates: [sameDayBetter, lateA], expect: [], forbid: ["better-times", "direct", "longer-stay"] }),
  a({ id: "D1", dataset: "date", description: "Longer holiday at a comparable price: 5 → 7 nights for 50 Kč more", selected: fiveNights, candidates: [fiveNights, sevenNights], expect: ["longer-stay"] }),
  a({ id: "D2", dataset: "date", description: "Same destination, better date: one day later saves 800 Kč", selected: sunday, candidates: [sunday, monday], expect: ["cheaper-date"] }),
  a({ id: "D3", dataset: "date", description: "A cheaper date 3 weeks away is not a 'nearby' alternative", selected: sunday, candidates: [sunday, offer({ origin: "PRG", dest: "FCO", depart: "2027-03-05", nights: 3, price: 900 })], expect: [], forbid: ["cheaper-date"] }),
  a({ id: "A1", dataset: "airport", description: "Pardubice 2 977 Kč cheaper than Prague, PED among the user's airports", selected: prgAlc, candidates: [prgAlc, pedAlc], allowedOrigins: ["PRG", "PED"], expect: ["other-airport"] }),
  a({ id: "A2", dataset: "airport", description: "The same saving is not suggested when PED is not among the user's airports", selected: prgAlc, candidates: [prgAlc, pedAlc], allowedOrigins: ["PRG", "VIE"], expect: [], forbid: ["other-airport"] }),
  a({ id: "A3", dataset: "airport", description: "Vienna 400 Kč cheaper is not worth it after ~600 Kč more ground transport", selected: prgBcn, candidates: [prgBcn, vieCheap], allowedOrigins: ["PRG", "VIE"], expect: [], forbid: ["other-airport"] }),
  // Held-out
  a({ id: "HT1", heldOut: true, dataset: "practicality", description: "Better times cost 900 Kč more on a 1 000 Kč fare — too dear to suggest", selected: lateA, candidates: [lateA, offer({ origin: "PRG", dest: "BCN", depart: "2027-03-06", nights: 2, price: 1900, times: day })], expect: [], forbid: ["better-times"] }),
  a({ id: "HD1", heldOut: true, dataset: "date", description: "Unknown flight times never produce a 'better times' claim", selected: fiveNights, candidates: [fiveNights, offer({ origin: "VIE", dest: "AGP", depart: "2027-04-11", nights: 5, price: 1850 })], expect: [], forbid: ["better-times"] }),
  a({ id: "HD2", heldOut: true, dataset: "date", description: "Two nights longer and 250 Kč cheaper (Catania pattern from the real catalogue)", selected: offer({ origin: "VIE", dest: "KRK", depart: "2027-01-13", nights: 5, price: 1350 }), candidates: [offer({ origin: "VIE", dest: "KRK", depart: "2027-01-13", nights: 7, price: 1100 })], expect: ["longer-stay"] }),
];
