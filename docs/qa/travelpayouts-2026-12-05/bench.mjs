// Bounded Travelpayouts Data API benchmark. Token is read from the env file
// given as argv[2] and is only ever sent in the X-Access-Token header.
// Nothing here prints the token; saved bodies are redacted defensively.
import fs from "node:fs";
import path from "node:path";

const envFile = process.argv[2];
const outDir = process.argv[3];
const only = process.argv[4]; // optional phase filter
const line = fs.readFileSync(envFile, "utf8").split("\n").find((l) => l.startsWith("TRAVELPAYOUTS_API_TOKEN="));
const TOKEN = line?.slice("TRAVELPAYOUTS_API_TOKEN=".length).trim().replace(/^["']|["']$/g, "");
if (!TOKEN) throw new Error("token missing");

const BASE = "https://api.travelpayouts.com";
const ORIGINS = ["PRG", "VIE", "PED", "BRQ", "OSR", "BTS", "KTW"];
const MONTHS = ["2026-12", "2027-01", "2027-02", "2027-07"]; // next three months + summer
const DELAY_MS = 450; // ≤ ~130 req/min, far below documented limits
const log = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const redact = (s) => s.split(TOKEN).join("<redacted>");

async function call(phase, name, p, params, { auth = true } = {}) {
  if (only && only !== phase) return;
  const qs = new URLSearchParams(params).toString();
  const url = `${BASE}${p}${qs ? `?${qs}` : ""}`;
  const t0 = performance.now();
  let status = 0;
  let text = "";
  let error;
  try {
    const res = await fetch(url, { headers: { ...(auth ? { "X-Access-Token": TOKEN } : {}), Accept: "application/json", "Accept-Encoding": "gzip" }, signal: AbortSignal.timeout(20000) });
    status = res.status;
    text = await res.text();
  } catch (e) {
    error = String(e?.message ?? e);
  }
  const ms = Math.round(performance.now() - t0);
  const file = `${phase}__${name}.json`.replace(/[^a-zA-Z0-9_.-]/g, "_");
  fs.writeFileSync(path.join(outDir, "raw", file), redact(text || ""));
  const entry = { phase, name, path: p, params, status, ms, bytes: text.length, error, file, at: new Date().toISOString() };
  log.push(entry);
  console.log(`${status} ${ms}ms ${String(text.length).padStart(8)}B ${phase} ${name}`);
  await sleep(DELAY_MS);
}

// 1. prices_for_dates round trip per origin × month
for (const o of ORIGINS) for (const m of MONTHS)
  await call("pfd_rt", `${o}_${m}`, "/aviasales/v3/prices_for_dates", { origin: o, departure_at: m, one_way: "false", direct: "false", sorting: "price", unique: "false", currency: "czk", market: "cz", limit: "1000", page: "1" });
// 2. prices_for_dates one-way per origin × month
for (const o of ORIGINS) for (const m of MONTHS)
  await call("pfd_ow", `${o}_${m}`, "/aviasales/v3/prices_for_dates", { origin: o, departure_at: m, one_way: "true", direct: "false", sorting: "price", unique: "false", currency: "czk", market: "cz", limit: "1000", page: "1" });
// 3. prices_for_dates direct-only round trip (Jan + Jul)
for (const o of ORIGINS) for (const m of ["2027-01", "2027-07"])
  await call("pfd_direct", `${o}_${m}`, "/aviasales/v3/prices_for_dates", { origin: o, departure_at: m, one_way: "false", direct: "true", sorting: "price", unique: "false", currency: "czk", market: "cz", limit: "1000", page: "1" });
// 4. recently found prices (v3 get_latest_prices + v2 prices/latest)
for (const o of ORIGINS)
  await call("latest_v3", o, "/aviasales/v3/get_latest_prices", { origin: o, currency: "czk", period_type: "year", group_by: "directions", one_way: "false", sorting: "price", limit: "1000", page: "1" });
for (const o of ORIGINS)
  await call("latest_v2", o, "/v2/prices/latest", { origin: o, currency: "czk", period_type: "year", one_way: "false", sorting: "price", limit: "1000", page: "1", show_to_affiliates: "true" });
// 5. cheapest / direct tickets (v1)
for (const o of ORIGINS) {
  await call("cheap_v1", o, "/v1/prices/cheap", { origin: o, destination: "-", depart_date: "2027-01", currency: "czk" });
  await call("direct_v1", o, "/v1/prices/direct", { origin: o, destination: "-", depart_date: "2027-01", currency: "czk" });
  await call("city_dirs", o, "/v1/city-directions", { origin: o, currency: "czk" });
  await call("special", o, "/aviasales/v3/get_special_offers", { origin: o, currency: "czk", market: "cz", locale: "en" });
}
// 6. price calendars for a few routes
for (const [o, d] of [["PRG", "BCN"], ["VIE", "TFS"], ["KTW", "AGP"]]) {
  await call("calendar_v1", `${o}_${d}`, "/v1/prices/calendar", { origin: o, destination: d, depart_date: "2027-02", calendar_type: "departure_date", currency: "czk" });
  await call("month_matrix", `${o}_${d}`, "/v2/prices/month-matrix", { origin: o, destination: d, month: "2027-02-01", currency: "czk", show_to_affiliates: "true" });
  await call("grouped_v3", `${o}_${d}`, "/aviasales/v3/grouped_prices", { origin: o, destination: d, group_by: "departure_at", departure_at: "2027-02", currency: "czk", market: "cz" });
  await call("monthly_v1", `${o}_${d}`, "/v1/prices/monthly", { origin: o, destination: d, currency: "czk" });
}
await call("week_matrix", "PRG_BCN", "/v2/prices/week-matrix", { origin: "PRG", destination: "BCN", depart_date: "2027-02-12", return_date: "2027-02-15", currency: "czk", show_to_affiliates: "true" });
await call("nearest", "PRG_BCN", "/v2/prices/nearest-places-matrix", { origin: "PRG", destination: "BCN", depart_date: "2027-02-12", return_date: "2027-02-15", currency: "czk", limit: "20", distance: "500", flexibility: "3", show_to_affiliates: "true" });
// 7. airline directions for the watched low-cost carriers
for (const a of ["W6", "QS", "U2", "FR", "PC", "EW", "VY", "DY", "V7"])
  await call("airline_dirs", a, "/v1/airline-directions", { airline_code: a, limit: "100" });
// 8. metadata (public, no token)
for (const f of ["airports", "airlines", "cities", "countries"]) await call("meta", f, `/data/en/${f}.json`, {}, { auth: false });
await call("meta", "routes", "/data/routes.json", {}, { auth: false });

fs.writeFileSync(path.join(outDir, `log${only ? `-${only}` : ""}.json`), JSON.stringify(log, null, 2));
console.log("requests", log.length);
