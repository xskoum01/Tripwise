// Offline analysis of the saved benchmark responses vs. the Tripwise catalogue copy.
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const cataloguePath = process.argv[3];
const NOW = new Date(process.argv[4] ?? Date.now());
const raw = (f) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "raw", f), "utf8"));
  } catch {
    return undefined;
  }
};
const log = JSON.parse(fs.readFileSync(path.join(dir, "log.json"), "utf8"));
const airports = raw("meta__airports.json") ?? [];
const airlinesMeta = raw("meta__airlines.json") ?? [];
const countries = raw("meta__countries.json") ?? [];
const cities = raw("meta__cities.json") ?? [];
const routes = raw("meta__routes.json") ?? [];
const AP = new Map(airports.map((a) => [a.code, a]));
const CITY = new Map(cities.map((c) => [c.code, c]));
const AL = new Map(airlinesMeta.map((a) => [a.code, a]));
const ORIGINS = ["PRG", "VIE", "PED", "BRQ", "OSR", "BTS", "KTW"];
const WATCH = { "Wizz Air": ["W6", "W4", "W9", "5W", "W1"], Smartwings: ["QS"], easyJet: ["U2", "EC", "DS", "EJU"], Ryanair: ["FR", "RK", "AL", "RR", "MAY"], Pegasus: ["PC"], Eurowings: ["EW"], Vueling: ["VY"], Norwegian: ["DY", "D8"], Volotea: ["V7"] };
const watchOf = (code) => Object.entries(WATCH).find(([, c]) => c.includes(code))?.[0];

function coords(code) {
  const a = AP.get(code) ?? CITY.get(code);
  return a?.coordinates ? [a.coordinates.lat, a.coordinates.lon] : undefined;
}
function km(a, b) {
  const ca = coords(a), cb = coords(b);
  if (!ca || !cb) return undefined;
  const R = 6371, r = (d) => (d * Math.PI) / 180;
  const dLat = r(cb[0] - ca[0]), dLon = r(cb[1] - ca[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(ca[0])) * Math.cos(r(cb[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const countryOf = (code) => (AP.get(code) ?? CITY.get(code))?.country_code;
const searchDate = (link) => {
  const m = /search_date=(\d{2})(\d{2})(\d{4})/.exec(link ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
};
const ageDays = (iso) => (iso ? (NOW - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86400000 : undefined);

// ── Normalise prices_for_dates tickets ──
const tickets = [];
for (const e of log.filter((l) => l.phase.startsWith("pfd_"))) {
  const body = raw(e.file);
  for (const t of body?.data ?? []) {
    const dest = t.destination_airport ?? t.destination;
    if (!dest || !t.departure_at || typeof t.price !== "number" || t.price <= 0) continue;
    const oneWay = e.phase === "pfd_ow";
    if (!oneWay && !t.return_at) continue;
    tickets.push({
      phase: e.phase,
      requestedOrigin: e.params.origin,
      originAirport: t.origin_airport ?? t.origin,
      dest,
      destCity: t.destination,
      depart: t.departure_at.slice(0, 10),
      ret: t.return_at?.slice(0, 10),
      price: t.price,
      airline: t.airline,
      transfers: t.transfers,
      returnTransfers: t.return_transfers,
      gate: t.gate,
      searchDate: searchDate(t.link),
      oneWay,
      km: km(t.origin_airport ?? e.params.origin, dest),
      country: countryOf(dest),
    });
  }
}

const uniq = (arr) => [...new Set(arr)];
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : "–");
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : undefined;
};
const quant = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : undefined;
};
const out = {};

// Response times per endpoint
out.endpoints = Object.entries(
  log.reduce((m, l) => {
    (m[l.phase] ??= []).push(l);
    return m;
  }, {}),
).map(([phase, ls]) => ({
  phase,
  requests: ls.length,
  ok: ls.filter((l) => l.status === 200).length,
  statuses: uniq(ls.map((l) => l.status)).join(","),
  medianMs: median(ls.map((l) => l.ms)),
  p90Ms: quant(ls.map((l) => l.ms), 0.9),
  nonEmpty: ls.filter((l) => {
    const b = raw(l.file);
    if (!b) return false;
    if (Array.isArray(b)) return b.length > 0;
    const d = b.data ?? b.prices;
    return Array.isArray(d) ? d.length > 0 : d && typeof d === "object" ? Object.keys(d).length > 0 : false;
  }).length,
}));

// Per origin
const rt = tickets.filter((t) => !t.oneWay);
const ow = tickets.filter((t) => t.oneWay);
const LONG_KM = 3500;
out.perOrigin = ORIGINS.map((o) => {
  const r = rt.filter((t) => t.requestedOrigin === o);
  const w = ow.filter((t) => t.requestedOrigin === o);
  const all = [...r, ...w];
  return {
    origin: o,
    rtOffers: uniq(r.map((t) => `${t.originAirport}|${t.dest}|${t.depart}|${t.ret}|${t.airline}`)).length,
    owOffers: uniq(w.map((t) => `${t.originAirport}|${t.dest}|${t.depart}|${t.airline}`)).length,
    destinations: uniq(all.map((t) => t.dest)).length,
    countries: uniq(all.map((t) => t.country).filter(Boolean)).length,
    airlines: uniq(all.map((t) => t.airline)).length,
    rtDepartDates: uniq(r.map((t) => t.depart)).length,
    longHaulDest: uniq(all.filter((t) => (t.km ?? 0) > LONG_KM).map((t) => t.dest)).length,
    europeDest: uniq(all.filter((t) => t.km !== undefined && t.km <= LONG_KM).map((t) => t.dest)).length,
    otherOriginAirports: uniq(all.filter((t) => t.originAirport !== o).map((t) => t.originAirport)).join(","),
    directShare: pct(r.filter((t) => t.transfers === 0 && t.returnTransfers === 0).length, r.length),
    cheapestRt: Math.min(...r.map((t) => t.price)),
  };
});

// Months
out.perMonth = ["2026-12", "2027-01", "2027-02", "2027-07"].map((m) => {
  const r = rt.filter((t) => t.depart.startsWith(m));
  return { month: m, rtOffers: r.length, destinations: uniq(r.map((t) => t.dest)).length, departDates: uniq(r.map((t) => t.depart)).length };
});

// Airlines
const byAirline = {};
for (const t of tickets) (byAirline[t.airline] ??= []).push(t);
out.airlinesTop = Object.entries(byAirline)
  .map(([code, ts]) => ({ code, name: AL.get(code)?.name ?? code, offers: ts.length, destinations: uniq(ts.map((t) => t.dest)).length, origins: uniq(ts.map((t) => t.requestedOrigin)).join(",") }))
  .sort((a, b) => b.offers - a.offers)
  .slice(0, 30);
out.watched = Object.entries(WATCH).map(([name, codes]) => {
  const ts = tickets.filter((t) => codes.includes(t.airline));
  return { airline: name, codes: codes.join("/"), offers: ts.length, rt: ts.filter((t) => !t.oneWay).length, ow: ts.filter((t) => t.oneWay).length, destinations: uniq(ts.map((t) => t.dest)).length, origins: uniq(ts.map((t) => t.requestedOrigin)).join(","), cheapest: ts.length ? Math.min(...ts.map((t) => t.price)) : undefined };
});
out.airlineCount = Object.keys(byAirline).length;

// Freshness
const ages = tickets.map((t) => ageDays(t.searchDate)).filter((a) => a !== undefined);
out.freshness = {
  withSearchDate: pct(ages.length, tickets.length),
  medianAgeDays: median(ages)?.toFixed(1),
  share_le1d: pct(ages.filter((a) => a <= 1).length, ages.length),
  share_le2d: pct(ages.filter((a) => a <= 2).length, ages.length),
  share_le3d: pct(ages.filter((a) => a <= 3).length, ages.length),
  share_gt7d: pct(ages.filter((a) => a > 7).length, ages.length),
  maxAgeDays: Math.max(...ages).toFixed(1),
};
// latest endpoints: found_at
const foundAges = [];
for (const e of log.filter((l) => l.phase === "latest_v2" || l.phase === "latest_v3")) for (const t of raw(e.file)?.data ?? []) if (t.found_at) foundAges.push((NOW - Date.parse(t.found_at)) / 86400000);
out.latestFoundAt = { n: foundAges.length, medianAgeDays: median(foundAges)?.toFixed(1), share_le2d: pct(foundAges.filter((a) => a <= 2).length, foundAges.length), maxAgeDays: foundAges.length ? Math.max(...foundAges).toFixed(1) : undefined };

// Field completeness
const fieldShare = (f) => pct(tickets.filter(f).length, tickets.length);
out.fields = {
  transfersPresent: fieldShare((t) => typeof t.transfers === "number"),
  returnTransfersPresent: fieldShare((t) => t.oneWay || typeof t.returnTransfers === "number"),
  originAirportDiffers: fieldShare((t) => t.originAirport !== t.requestedOrigin),
  destCityDiffersFromAirport: fieldShare((t) => t.destCity && t.destCity !== t.dest),
  gates: uniq(tickets.map((t) => t.gate)).length,
};

// Catalogue comparison
const cat = JSON.parse(fs.readFileSync(cataloguePath, "utf8"));
const active = cat.offers.filter((o) => Date.parse(o.expiresAt) > NOW.getTime());
const catRoutes = new Set(cat.offers.map((o) => `${o.origin}|${o.destinationCode}`));
const catDests = new Set(cat.offers.map((o) => o.destinationCode));
const catTrips = new Map(cat.offers.map((o) => [`${o.origin}|${o.destinationCode}|${o.departDate}|${o.returnDate}`, o]));
const tpRoutes = new Set(rt.map((t) => `${t.originAirport}|${t.dest}`));
const tpDests = new Set(tickets.map((t) => t.dest));
const sameTrips = rt.filter((t) => catTrips.has(`${t.originAirport}|${t.dest}|${t.depart}|${t.ret}`));
const priceDiffs = sameTrips.map((t) => {
  const o = catTrips.get(`${t.originAirport}|${t.dest}|${t.depart}|${t.ret}`);
  return { trip: `${t.originAirport}-${t.dest} ${t.depart}/${t.ret}`, tp: t.price, tpAirline: t.airline, tpSearchDate: t.searchDate, cat: o.priceCzk, catProvider: o.source.provider, catAirline: o.flight.airline, ratio: +(t.price / o.priceCzk).toFixed(2) };
});
out.catalogue = {
  offers: cat.offers.length,
  active: active.length,
  catRoutes: catRoutes.size,
  catDests: catDests.size,
  tpRtRoutes: tpRoutes.size,
  tpDests: tpDests.size,
  newRoutes: [...tpRoutes].filter((r) => !catRoutes.has(r)).length,
  overlapRoutes: [...tpRoutes].filter((r) => catRoutes.has(r)).length,
  catRoutesMissingInTp: [...catRoutes].filter((r) => !tpRoutes.has(r)).length,
  newDests: [...tpDests].filter((d) => !catDests.has(d)).length,
  exactTripOverlap: sameTrips.length,
  priceRatioMedian: median(priceDiffs.map((p) => p.ratio)),
  priceRatioCheaperShare: pct(priceDiffs.filter((p) => p.ratio < 0.98).length, priceDiffs.length),
  priceSamples: priceDiffs.slice(0, 15),
};
// New destinations: examples (cheapest RT per new destination, fresh ≤ 3 days)
const newDestList = {};
for (const t of rt) {
  if (catDests.has(t.dest)) continue;
  const k = t.dest;
  if (!newDestList[k] || t.price < newDestList[k].price) newDestList[k] = t;
}
out.newDestExamples = Object.values(newDestList)
  .sort((a, b) => a.price - b.price)
  .slice(0, 40)
  .map((t) => ({ trip: `${t.originAirport}→${t.dest} (${(AP.get(t.dest) ?? CITY.get(t.dest))?.name ?? t.destCity}, ${t.country})`, dates: `${t.depart}/${t.ret}`, price: t.price, airline: t.airline, stops: `${t.transfers}/${t.returnTransfers}`, found: t.searchDate, km: Math.round(t.km ?? 0) }));
out.newDestTotals = { newDestinations: Object.keys(newDestList).length, newLongHaul: Object.values(newDestList).filter((t) => (t.km ?? 0) > LONG_KM).length, newEurope: Object.values(newDestList).filter((t) => (t.km ?? 0) <= LONG_KM).length };

// Watched low-cost airlines: routes not in catalogue
out.watchedNewRoutes = Object.entries(WATCH).map(([name, codes]) => {
  const ts = rt.filter((t) => codes.includes(t.airline));
  const routesW = uniq(ts.map((t) => `${t.originAirport}|${t.dest}`));
  return { airline: name, rtRoutes: routesW.length, notInCatalogue: routesW.filter((r) => !catRoutes.has(r)).length, examples: routesW.filter((r) => !catRoutes.has(r)).slice(0, 8).join(" ") };
});

// One-way coverage for Eurotrip: European one-way legs between non-origin airports? (only origin-based here)
out.oneWay = { offers: ow.length, destinations: uniq(ow.map((t) => t.dest)).length, europe: uniq(ow.filter((t) => (t.km ?? 0) <= LONG_KM).map((t) => t.dest)).length, lowCost: ow.filter((t) => watchOf(t.airline)).length, departDates: uniq(ow.map((t) => t.depart)).length };

// Metadata
out.meta = { airports: airports.length, airlines: airlinesMeta.length, cities: cities.length, countries: countries.length, routes: routes.length, routesFromOrigins: Object.fromEntries(ORIGINS.map((o) => [o, uniq(routes.filter((r) => r.departure_airport_iata === o).map((r) => r.arrival_airport_iata)).length])) };
// Routes.json airline coverage for watched airlines from our origins
out.metaWatchedRoutes = Object.fromEntries(Object.entries(WATCH).map(([n, codes]) => [n, routes.filter((r) => ORIGINS.includes(r.departure_airport_iata) && codes.includes(r.airline_iata)).length]));

// Special offers / city directions / cheap
const specials = log.filter((l) => l.phase === "special").flatMap((l) => raw(l.file)?.data ?? []);
out.special = { n: specials.length, sample: specials.slice(0, 3) };
out.cityDirections = Object.fromEntries(log.filter((l) => l.phase === "city_dirs").map((l) => [l.params.origin, Object.keys(raw(l.file)?.data ?? {}).length]));
out.cheapV1 = Object.fromEntries(log.filter((l) => l.phase === "cheap_v1").map((l) => [l.params.origin, Object.keys(raw(l.file)?.data ?? {}).length]));
out.directV1 = Object.fromEntries(log.filter((l) => l.phase === "direct_v1").map((l) => [l.params.origin, Object.keys(raw(l.file)?.data ?? {}).length]));
out.airlineDirs = Object.fromEntries(log.filter((l) => l.phase === "airline_dirs").map((l) => [l.params.airline_code, Object.keys(raw(l.file)?.data ?? {}).length]));

fs.writeFileSync(path.join(dir, "analysis.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
