import { formatCzk, formatShortRange, monthLabel, nightsLabel, originGenitive, originName } from "@/lib/format/czech";
import type { HolidayType, WatchCriteria, WatchEvent, WatchKind, WatchRule, WatchStatus } from "./model";
import { SCOPE_LABEL } from "./scope";

/** Czech, human-readable descriptions of rules and alerts. Pure. */

export const KIND_LABEL: Record<WatchKind, string> = {
  "exact-flight": "Konkrétní let",
  destination: "Destinace",
  holiday: "Dovolená",
  opportunity: "Příležitosti",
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

export const EVENT_LABEL: Record<WatchEvent["kind"], string> = {
  "new-match": "Nová shoda",
  "target-reached": "Cílová cena dosažena",
  "price-drop": "Zlevnění",
  "better-dates": "Levnější termín",
  "better-connection": "Lepší spojení",
};

function datesText(c: WatchCriteria): string | undefined {
  const d = c.dates;
  switch (d.mode) {
    case "exact":
      return formatShortRange(d.departDate, d.returnDate);
    case "window":
      return d.label ? `${d.label} (${formatShortRange(d.from, d.to)})` : `odlet ${formatShortRange(d.from, d.to)}`;
    case "month":
      return monthLabel(d.month);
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
  if (c.destination) parts.push(c.destination.label);
  if (c.holidayType !== "any") parts.push(HOLIDAY_LABEL[c.holidayType]);
  if (c.scope !== "world") parts.push(SCOPE_LABEL[c.scope]);
  const dates = datesText(c);
  if (dates) parts.push(dates);
  const nights = nightsText(c);
  if (nights && rule.kind !== "exact-flight") parts.push(nights);
  if (c.targetPriceCzk !== undefined) {
    const what = c.budgetKind === "total" ? "celý výlet" : "letenka";
    parts.push(rule.kind === "exact-flight" || rule.kind === "eurotrip" ? `cíl ${formatCzk(c.targetPriceCzk)} / os.` : `${what} do ${formatCzk(c.targetPriceCzk)} / os.`);
  }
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
