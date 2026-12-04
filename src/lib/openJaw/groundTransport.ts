/**
 * Ground transport between the home-region airports (client-safe, pure).
 *
 * Rough public-transport estimates airport → airport (incl. the transfer into
 * and out of the city): typical one-way fare per person and door-to-door time.
 * They are ESTIMATES, not timetables or prices from a provider — the UI always
 * says so, and a pair that is not listed is "unknown", never zero.
 * Override with OPEN_JAW_GROUND_TRANSPORT ("PRG-VIE:450:240,BRQ-VIE:300:150").
 */

export type GroundLink = { priceCzk: number; minutes: number };

const ESTIMATES: Record<string, GroundLink> = {
  "PRG-VIE": { priceCzk: 450, minutes: 270 },
  "PRG-BRQ": { priceCzk: 250, minutes: 180 },
  "PRG-PED": { priceCzk: 180, minutes: 120 },
  "PRG-BTS": { priceCzk: 450, minutes: 300 },
  "PRG-OSR": { priceCzk: 350, minutes: 240 },
  "PRG-KTW": { priceCzk: 600, minutes: 360 },
  "VIE-BRQ": { priceCzk: 300, minutes: 150 },
  "VIE-BTS": { priceCzk: 200, minutes: 75 },
  "VIE-PED": { priceCzk: 450, minutes: 270 },
  "VIE-OSR": { priceCzk: 450, minutes: 240 },
  "VIE-KTW": { priceCzk: 650, minutes: 330 },
  "BRQ-BTS": { priceCzk: 250, minutes: 150 },
  "BRQ-PED": { priceCzk: 200, minutes: 150 },
  "BRQ-OSR": { priceCzk: 250, minutes: 150 },
  "BRQ-KTW": { priceCzk: 400, minutes: 240 },
  "BTS-OSR": { priceCzk: 400, minutes: 240 },
  "BTS-KTW": { priceCzk: 550, minutes: 300 },
  "OSR-KTW": { priceCzk: 250, minutes: 150 },
  "PED-OSR": { priceCzk: 300, minutes: 210 },
};

function key(a: string, b: string) {
  return [a, b].sort().join("-");
}

function parseOverrides(raw: string | undefined): Record<string, GroundLink> {
  const out: Record<string, GroundLink> = {};
  for (const part of (raw ?? "").split(",")) {
    const m = /^([A-Z]{3})-([A-Z]{3}):(\d+):(\d+)$/.exec(part.trim());
    if (m) out[key(m[1], m[2])] = { priceCzk: Number(m[3]), minutes: Number(m[4]) };
  }
  return out;
}

export function groundTransportTable(env: Record<string, string | undefined> = {}): Record<string, GroundLink> {
  const base = Object.fromEntries(Object.entries(ESTIMATES).map(([k, v]) => [key(...(k.split("-") as [string, string])), v]));
  return { ...base, ...parseOverrides(env.OPEN_JAW_GROUND_TRANSPORT) };
}

/** Estimate between two airports; same airport = nothing to add; unknown pair = undefined. */
export function groundLink(from: string, to: string, table: Record<string, GroundLink> = groundTransportTable()): GroundLink | undefined {
  if (from === to) return { priceCzk: 0, minutes: 0 };
  return table[key(from, to)];
}

/** Airports a traveller from `origin` may sensibly return to (known ground link, excl. the origin itself). */
export function nearbyReturnAirports(origin: string, table: Record<string, GroundLink> = groundTransportTable(), maxMinutes = 300): string[] {
  return Object.entries(table)
    .filter(([k, link]) => k.split("-").includes(origin) && link.minutes <= maxMinutes)
    .sort((a, b) => a[1].minutes - b[1].minutes)
    .map(([k]) => k.split("-").find((code) => code !== origin)!)
    .filter((code, i, all) => all.indexOf(code) === i);
}
