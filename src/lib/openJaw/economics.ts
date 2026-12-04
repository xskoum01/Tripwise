import type { EurotripLeg } from "@/lib/eurotrip/types";
import { originGenitive, originName } from "@/lib/format/czech";
import { groundLink, groundTransportTable, type GroundLink } from "./groundTransport";

/**
 * Open-jaw economics (pure, client-safe): is returning to another airport
 * worth it once the ground transport is paid for?
 *
 * Every price comes from genuine one-way flights returned by the provider —
 * never half of a round-trip price. The original round trip stays the
 * baseline (same-airport return is the default); another airport is only
 * recommended when the saving survives the transport home, the extra time is
 * acceptable and the transport cost is known. Unknown transport → "uncertain",
 * never a promised saving.
 */

export type TransportPreference = "public" | "car" | "flexible";

export const TRANSPORT_OPTIONS: Array<[TransportPreference, string, string]> = [
  ["public", "Veřejnou dopravou", "Domů jedeš vlakem nebo autobusem z letiště, kam přiletíš."],
  ["car", "Auto na letišti odletu", "Auto čeká na letišti odletu — musíš se pro něj vrátit."],
  ["flexible", "Domluvím si to", "Odvoz si zařídíš sám; cenu dopravy nepočítáme."],
];

export type OpenJawPolicy = {
  /** Minimum saving for the whole group (CZK) … */
  minSavingCzk: number;
  /** … and as a share of the baseline. Both must hold. */
  minSavingShare: number;
  /** Extra door-to-door time that is still acceptable (minutes). */
  maxExtraMinutes: number;
};

export const DEFAULT_OPEN_JAW_POLICY: OpenJawPolicy = { minSavingCzk: 300, minSavingShare: 0.1, maxExtraMinutes: 300 };

export type OpenJawVerdict = "recommended" | "not-worth" | "uncertain" | "same-airport";

export type OpenJawOption = {
  returnAirport: string;
  outbound: EurotripLeg;
  inbound: EurotripLeg;
  /** Both one-way flights, per person. */
  flightsPerPersonCzk: number;
  /** Ground transport estimate (per person) from the return airport, undefined = unknown. */
  ground?: GroundLink;
  /** Flights × travellers + ground transport (undefined when the transport cost is unknown or not counted). */
  totalCzk?: number;
  /** Baseline total − this total; positive = cheaper. */
  savingCzk?: number;
  /** Extra time compared with the return to the departure airport (minutes), when known. */
  extraMinutes?: number;
  verdict: OpenJawVerdict;
  reasons: string[];
};

export type OpenJawComparison = {
  origin: string;
  destination: string;
  adults: number;
  preference: TransportPreference;
  /** The original round trip (per person) — what the user would buy otherwise. */
  baselinePerPersonCzk: number;
  baselineTotalCzk: number;
  options: OpenJawOption[];
  /** The best recommended option, if any. */
  recommended?: OpenJawOption;
  notes: string[];
};

function cheapest(legs: EurotripLeg[]): EurotripLeg | undefined {
  return [...legs].sort((a, b) => a.priceCzk - b.priceCzk || (a.stops ?? 9) - (b.stops ?? 9))[0];
}

function cheapestPerAirport(legs: EurotripLeg[]): Map<string, EurotripLeg> {
  const out = new Map<string, EurotripLeg>();
  for (const leg of legs) {
    const best = out.get(leg.to);
    if (!best || leg.priceCzk < best.priceCzk || (leg.priceCzk === best.priceCzk && (leg.stops ?? 9) < (best.stops ?? 9))) out.set(leg.to, leg);
  }
  return out;
}

const kc = (n: number) => `${Math.round(n).toLocaleString("cs-CZ")} Kč`;
const hours = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);

export function compareOpenJaw(input: {
  origin: string;
  destination: string;
  baselinePerPersonCzk: number;
  adults: number;
  preference: TransportPreference;
  outbound: EurotripLeg[];
  inbound: EurotripLeg[];
  policy?: OpenJawPolicy;
  table?: Record<string, GroundLink>;
}): OpenJawComparison {
  const { origin, destination, adults, preference } = input;
  const policy = input.policy ?? DEFAULT_OPEN_JAW_POLICY;
  const table = input.table ?? groundTransportTable();
  const baselineTotalCzk = input.baselinePerPersonCzk * adults;
  const notes: string[] = [];
  const out = cheapest(input.outbound.filter((leg) => leg.from === origin && leg.to === destination));
  if (!out) {
    notes.push("Google Flights nenašel jednosměrný let tam pro tento den — návrat na jiné letiště nejde spočítat.");
    return { origin, destination, adults, preference, baselinePerPersonCzk: input.baselinePerPersonCzk, baselineTotalCzk, options: [], notes };
  }
  const returns = cheapestPerAirport(input.inbound.filter((leg) => leg.from === destination));
  const home = returns.get(origin);
  const options: OpenJawOption[] = [];

  for (const [airport, inbound] of returns) {
    const flightsPerPersonCzk = out.priceCzk + inbound.priceCzk;
    const reasons: string[] = [];
    if (airport === origin) {
      const total = flightsPerPersonCzk * adults;
      reasons.push(`Dvě jednosměrné letenky se stejným letištěm: ${kc(total)} oproti zpáteční ${kc(baselineTotalCzk)}.`);
      options.push({ returnAirport: airport, outbound: out, inbound, flightsPerPersonCzk, ground: { priceCzk: 0, minutes: 0 }, totalCzk: total, savingCzk: baselineTotalCzk - total, extraMinutes: 0, verdict: "same-airport", reasons });
      continue;
    }
    const ground = groundLink(airport, origin, table);
    const flightDelta = home?.durationMin !== undefined && inbound.durationMin !== undefined ? Math.max(0, inbound.durationMin - home.durationMin) : 0;
    const extraMinutes = ground ? ground.minutes + flightDelta : undefined;
    if ((inbound.stops ?? 0) > (home?.stops ?? 0)) reasons.push(`Zpáteční let má ${inbound.stops} přestup(y) navíc.`);

    let totalCzk: number | undefined;
    let verdict: OpenJawVerdict;
    if (preference === "flexible") {
      // Transport arranged by the traveller: the flight saving is real, the transport cost is unknown.
      verdict = "uncertain";
      reasons.push(`Letenky vyjdou na ${kc(flightsPerPersonCzk * adults)}; cenu cesty z ${originGenitive(airport)} si započítej sám.`);
    } else if (!ground) {
      verdict = "uncertain";
      reasons.push(`Cestu ${originName(airport)} → ${originName(origin)} neumíme odhadnout, úsporu proto nezaručujeme.`);
    } else {
      totalCzk = flightsPerPersonCzk * adults + ground.priceCzk * adults;
      const saving = baselineTotalCzk - totalCzk;
      const enough = saving >= policy.minSavingCzk && saving >= baselineTotalCzk * policy.minSavingShare;
      const fast = (extraMinutes ?? Infinity) <= policy.maxExtraMinutes;
      reasons.push(
        preference === "car"
          ? `Auto čeká na letišti odletu (${originName(origin)}): cesta pro něj z ${originGenitive(airport)} zhruba ${hours(ground.minutes)} a ${kc(ground.priceCzk * adults)} (odhad).`
          : `Cesta ${originName(airport)} → ${originName(origin)} veřejnou dopravou zhruba ${hours(ground.minutes)} a ${kc(ground.priceCzk * adults)} (odhad).`,
      );
      if (saving <= 0) reasons.push(`I s dopravou vyjde dráž o ${kc(-saving)}.`);
      else if (!enough) reasons.push(`Úspora ${kc(saving)} je po započtení dopravy příliš malá.`);
      else reasons.push(`Ušetříš zhruba ${kc(saving)} i po započtení dopravy.`);
      if (!fast) reasons.push(`Cesta domů se prodlouží asi o ${hours(extraMinutes ?? 0)}.`);
      verdict = enough && fast ? "recommended" : "not-worth";
    }
    options.push({ returnAirport: airport, outbound: out, inbound, flightsPerPersonCzk, ground, totalCzk, savingCzk: totalCzk === undefined ? undefined : baselineTotalCzk - totalCzk, extraMinutes, verdict, reasons });
  }

  if (!home) notes.push(`Jednosměrný návrat do ${originGenitive(origin)} ve stejný den Google Flights nevrátil — srovnáváme se zpáteční letenkou.`);
  const order: Record<OpenJawVerdict, number> = { recommended: 0, "same-airport": 1, uncertain: 2, "not-worth": 3 };
  options.sort((a, b) => order[a.verdict] - order[b.verdict] || (b.savingCzk ?? -Infinity) - (a.savingCzk ?? -Infinity) || a.flightsPerPersonCzk - b.flightsPerPersonCzk);
  const recommended = options.find((o) => o.verdict === "recommended");
  notes.push("Lety tam a zpět jsou dvě samostatné letenky: při zpoždění prvního letu druhá aerolinka nic nekompenzuje.");
  notes.push("Ceny pozemní dopravy jsou orientační odhady Tripwise, ne jízdní řády.");
  return { origin, destination, adults, preference, baselinePerPersonCzk: input.baselinePerPersonCzk, baselineTotalCzk, options, recommended, notes };
}
