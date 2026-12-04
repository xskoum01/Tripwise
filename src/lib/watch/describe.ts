import { formatCzk, formatDateCz, formatRelative, formatShortRange, monthLabel, nightsLabel, originGenitive, originName } from "@/lib/format/czech";
import { destinationsOf, travelTypesOf, type HolidayType, type TravelType, type WatchCriteria, type WatchEvent, type WatchKind, type WatchRule, type WatchStatus } from "./model";
import { SCOPE_LABEL } from "./scope";

/** Czech, human-readable descriptions of rules and alerts. Pure. */

/** Destination / holiday / opportunity rules come from the same form — one label for them. */
export const KIND_LABEL: Record<WatchKind, string> = {
  "exact-flight": "Konkrétní let",
  destination: "Cestovní příležitost",
  holiday: "Cestovní příležitost",
  opportunity: "Cestovní příležitost",
  eurotrip: "Eurotrip",
};

export const KIND_HINT: Record<WatchKind, string> = {
  "exact-flight": "Přesně tento let a termín — upozorníme na zlevnění, lepší termín nebo spojení.",
  destination: "Jedno místo v libovolném nebo zvoleném termínu.",
  holiday: "Typ dovolené (moře, město, teplo) v daném termínu.",
  opportunity: "Cokoli zajímavého z tvých letišť pod zvolenou cenu.",
  eurotrip: "Uložený Eurotrip — porovnáváme jen uložené ceny.",
};

export const STATUS_LABEL: Record<WatchStatus, string> = { active: "Aktivní", paused: "Pozastavený", ended: "Ukončený" };

export const HOLIDAY_LABEL: Record<HolidayType, string> = { any: "Jakákoli", sea: "K moři", city: "Město", warm: "Za teplem" };
export const TRAVEL_TYPE_LABEL: Record<TravelType, string> = { sea: "K moři", city: "Města", warm: "Za teplem", weekend: "Víkendy" };

export const EVENT_LABEL: Record<WatchEvent["kind"], string> = {
  "new-match": "Nová nabídka v limitu",
  "target-reached": "Cílová cena dosažena",
  "price-drop": "Zlevnění stejného letu",
  "new-low": "Nejnižší cena destinace",
  "better-dates": "Levnější termín",
  "better-connection": "Lepší spojení",
};

/** Why the alert was raised — one short Czech sentence. */
export function eventReason(event: WatchEvent): string {
  const prev = event.previousPriceCzk !== undefined ? formatCzk(event.previousPriceCzk) : undefined;
  switch (event.kind) {
    case "new-match":
      return "Nová nabídka, která splňuje všechny podmínky včetně cenového limitu.";
    case "target-reached":
      return "Cena je na tvé cílové ceně nebo pod ní.";
    case "price-drop":
      return prev ? `Stejný let (stejné spoje a termín) zlevnil z ${prev}.` : "Stejný let zlevnil.";
    case "new-low":
      return `Nejnižší cena této destinace z ${event.evidence?.observations ?? "více"} dřívějších pozorování${prev ? ` (dosud nejníž ${prev})` : ""}.`;
    case "better-dates":
      return prev ? `Stejná destinace v jiném termínu, výrazně levněji než hlídaný let (${prev}).` : "Výrazně levnější termín stejné destinace.";
    case "better-connection":
      return prev ? `Méně přestupů nebo kratší cesta ve stejném termínu za podobnou cenu (dosud ${prev}).` : "Méně přestupů nebo kratší cesta za podobnou cenu.";
  }
}

function datesText(c: WatchCriteria): string | undefined {
  const d = c.dates;
  switch (d.mode) {
    case "exact":
      return formatShortRange(d.departDate, d.returnDate);
    case "window":
      return d.label ? `${d.label} (${formatShortRange(d.from, d.to)})` : `odlet ${formatShortRange(d.from, d.to)}`;
    case "range":
      return `celá cesta ${formatDateCz(d.from)} – ${formatDateCz(d.to)}`;
    case "rolling":
      return `příští ${d.months} měsíce`;
    case "month":
      return monthLabel(d.month);
    case "any":
      return "dlouhodobě";
    default:
      return undefined;
  }
}

function nightsText(c: WatchCriteria): string | undefined {
  if (c.minNights === undefined && c.maxNights === undefined) return undefined;
  if (c.minNights !== undefined && c.minNights === c.maxNights) return nightsLabel(c.minNights);
  if (c.minNights !== undefined && c.maxNights !== undefined) return `${c.minNights}–${c.maxNights} nocí`;
  return c.minNights !== undefined ? `aspoň ${nightsLabel(c.minNights)}` : `nejvýš ${nightsLabel(c.maxNights as number)}`;
}

/** Short criteria chips, e.g. ["z Prahy, Vídně", "K moři", "Leden 2027", "4–6 nocí", "letenka do 2 500 Kč / os."]. */
export function criteriaParts(rule: WatchRule): string[] {
  const c = rule.criteria;
  const parts: string[] = [];
  if (c.origins.length > 0) parts.push(`odlet ${c.origins.map(originName).join(", ")}`);
  if (c.returnAirports && c.returnAirports.length > 0) parts.push(`návrat do ${c.returnAirports.map(originGenitive).join(", ")}`);
  const destinations = destinationsOf(c);
  if (destinations.length > 0) parts.push(destinations.map((d) => d.label).join(" / "));
  const types = travelTypesOf(c);
  if (types.length > 0) parts.push(types.map((t) => TRAVEL_TYPE_LABEL[t]).join(" / "));
  if (c.weekendOnly) parts.push("přes víkend");
  if (c.scope !== "world") parts.push(SCOPE_LABEL[c.scope]);
  const dates = datesText(c);
  if (dates) parts.push(dates);
  const nights = nightsText(c);
  if (nights && rule.kind !== "exact-flight") parts.push(nights);
  if (c.targetPriceCzk !== undefined) {
    const what = c.budgetKind === "total" ? "celý výlet" : "letenka";
    parts.push(rule.kind === "exact-flight" || rule.kind === "eurotrip" ? `cíl ${formatCzk(c.targetPriceCzk)} / os.` : `${what} do ${formatCzk(c.targetPriceCzk)} / os.`);
  }
  if (c.maxTripCzk !== undefined) parts.push(`celý výlet do ${formatCzk(c.maxTripCzk)} / os.`);
  if (c.directOnly) parts.push("jen přímé lety");
  if (c.minTemperatureC !== undefined) parts.push(`od ${c.minTemperatureC} °C`);
  if (c.passengers > 1) parts.push(`${c.passengers} cestující`);
  parts.push(`zlevnění od ${c.priceDrop.percent} % a ${formatCzk(c.priceDrop.minCzk)}`);
  return parts;
}

export function eventText(event: WatchEvent): string {
  const where = event.offer ? `${originName(event.offer.origin)} → ${event.offer.city}, ${formatShortRange(event.offer.departDate, event.offer.returnDate)}` : "Eurotrip";
  const price = formatCzk(event.priceCzk);
  switch (event.kind) {
    case "new-match":
      return `${where} za ${price} / os.`;
    case "new-low":
      return `${where} za ${price} / os.${event.previousPriceCzk !== undefined ? ` (dosud nejníž ${formatCzk(event.previousPriceCzk)})` : ""}`;
    case "target-reached":
      return `${where}: ${price} / os. — pod tvou cílovou cenou`;
    case "price-drop":
      return `${where}: ${event.previousPriceCzk !== undefined ? `${formatCzk(event.previousPriceCzk)} → ` : ""}${price} / os.`;
    case "better-dates":
      return `${where} za ${price} / os.${event.previousPriceCzk !== undefined ? ` (hlídaný let ${formatCzk(event.previousPriceCzk)})` : ""}`;
    case "better-connection":
      return `${where}: méně přestupů nebo kratší cesta za ${price} / os.`;
  }
}

/**
 * How fresh a catalogue price is. Catalogue prices are indicative: the date
 * says when a scan or a search last actually saw it — never a fresh check
 * with the airline.
 */
export function priceFreshnessText(lastCheckedAt: string | undefined, now: Date): string {
  if (!lastCheckedAt) return "Cena z katalogu (orientační), čas zjištění neznámý";
  const hours = (now.getTime() - new Date(lastCheckedAt).getTime()) / 3_600_000;
  const when = formatRelative(lastCheckedAt, now);
  if (hours < 12) return `Cena zjištěna ${when} · orientační, z katalogu`;
  return `Starší cena, zjištěna ${when} · orientační, z katalogu`;
}
