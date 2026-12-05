import { buildGoogleFlightsUrl } from "./googleFlights";

/**
 * "Porovnat cenu jinde" — pre-filled searches on flight metasearch / OTA sites.
 * These are links only (no scraping, no prices fetched). Each format was
 * verified manually in a browser on 2026-12-02: route, dates, passengers and
 * currency were pre-filled correctly. Google Flights uses the shared builder
 * (googleFlights.ts, re-verified on 2026-12-05).
 */

export type ComparisonLink = { name: string; url: string };

export type ComparisonInput = {
  origin: string;
  destination: string;
  departDate: string; // YYYY-MM-DD
  returnDate: string; // YYYY-MM-DD
  adults: number;
};

function yymmdd(date: string): string {
  const [y, m, d] = date.split("-");
  return `${y.slice(2)}${m}${d}`;
}

function pelikanDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}_${m}_${d}`;
}

export function buildComparisonLinks({ origin, destination, departDate, returnDate, adults }: ComparisonInput): ComparisonLink[] {
  const pax = Math.min(9, Math.max(1, Math.round(adults)));
  const kiwi = new URLSearchParams({ from: origin, to: destination, departure: departDate, return: returnDate, adults: String(pax), currency: "czk", lang: "cz" });

  return [
    { name: "Google Flights", url: buildGoogleFlightsUrl({ tripType: "round-trip", origin, destination, departDate, returnDate, adults: pax }) },
    {
      name: "Skyscanner",
      url: `https://www.skyscanner.cz/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/${yymmdd(departDate)}/${yymmdd(returnDate)}/?adultsv2=${pax}&cabinclass=economy&rtn=1&currency=CZK&locale=cs-CZ&market=CZ`,
    },
    { name: "Kiwi.com", url: `https://www.kiwi.com/deep?${kiwi.toString()}` },
    {
      name: "Pelikán",
      url: `https://www.pelikan.cz/cs/letenky/T:1,P:${pax}000E_0_0,CDF:A${origin},CDT:A${destination},R:1,DD:${pelikanDate(departDate)},DR:${pelikanDate(returnDate)}/`,
    },
  ];
}
