import { formatRelative } from "@/lib/format/czech";
import { freshnessOf } from "./catalogue";
import type { CatalogueOffer, OfferFreshness } from "./types";

/**
 * Presentation rules for offer trust signals. Keeps the distinction between
 * verified live prices and indicative prices in one place.
 */

/**
 *  - verified   — bookable offer confirmed by an official provider API
 *  - current    — complete itinerary from a live Google Flights search (not airline-confirmed)
 *  - indicative — discovery / cached prices (Explore, fare finders, caches)
 */
export type PriceKind = "verified" | "current" | "indicative";

export function priceKindOf(offer: CatalogueOffer): PriceKind {
  if (offer.source.availabilityStatus === "verified" && offer.source.priceStatus === "live") return "verified";
  if ((offer.source.provider === "serpapi-flights" || offer.source.provider === "ignav") && offer.source.priceStatus === "live" && offer.flight.completeness === "complete") return "current";
  return "indicative";
}

export const PRICE_KIND_SHORT: Record<PriceKind, string> = {
  verified: "Ověřená cena",
  current: "Aktuální cena",
  indicative: "Orientační cena",
};

/** The tight badge on a destination card (it sits right above the price): "Orientační · ověřeno před 9 h". */
export const PRICE_KIND_BADGE: Record<PriceKind, string> = {
  verified: "Ověřená",
  current: "Aktuální",
  indicative: "Orientační",
};

export function priceKindExplanation(offer: CatalogueOffer): string {
  if (priceKindOf(offer) === "verified") {
    return "Živá cena z ověřeného zdroje v okamžiku kontroly. I tak se může do nákupu změnit.";
  }
  if (priceKindOf(offer) === "current" && offer.source.provider === "ignav") {
    return "Cena z vyhledávání letů (Ignav) v čase kontroly — nejde o potvrzení aerolinky a dostupnost nezaručujeme.";
  }
  if (priceKindOf(offer) === "current") {
    return "Cena z vyhledávání Google Flights v čase kontroly — nejde o potvrzení aerolinky a dostupnost nezaručujeme.";
  }
  if (offer.source.provider === "serpapi-explore") {
    return "Orientační cena z Google Travel Explore. Konkrétní lety a aktuální cenu načteš tlačítkem „Aktualizovat cenu“.";
  }
  if (offer.source.provider === "serpapi-calendar") {
    return "Orientační cena z cenového kalendáře Google Flights. Konkrétní lety a aktuální cenu načteš tlačítkem „Aktualizovat cenu“.";
  }
  if (offer.source.provider === "ignav-calendar") {
    return "Orientační cena z cenového kalendáře Ignav. Konkrétní lety a aktuální cenu načteš tlačítkem „Aktualizovat cenu“.";
  }
  if (offer.source.provider === "travelpayouts") {
    return "Orientační cena z mezipaměti Aviasales (Travelpayouts): zjistili ji jiní uživatelé v posledních dnech, nejde o živě ověřenou nabídku. Časy příletu, zpáteční let a zavazadla zdroj neuvádí — ověř je u aerolinky.";
  }
  if (offer.source.provider === "ryanair-unofficial") {
    return "Orientační cena z veřejného ceníku Ryanairu (neoficiální zdroj pro osobní použití). Dostupnost ani finální cenu negarantujeme — ověř je u aerolinky.";
  }
  return "Orientační cena — dostupnost ani finální cenu zdroj negarantuje. Ověř ji u aerolinky.";
}

/** Where a price-only offer came from — named on the trip detail ("našli jsme v …"). */
export function priceOnlySourceName(offer: Pick<CatalogueOffer, "source">): string {
  switch (offer.source.provider) {
    case "travelpayouts":
      return "mezipaměti Aviasales (Travelpayouts)";
    case "serpapi-calendar":
      return "cenovém kalendáři Google Flights";
    case "ignav-calendar":
      return "cenovém kalendáři Ignav";
    default:
      return "Google Travel Explore";
  }
}

/** Who stated "direct" for a trip whose flights are not known yet. */
export function directHintLabel(offer: Pick<CatalogueOffer, "source">): string {
  if (offer.source.provider === "ignav-calendar") return "přímý (podle Ignav)";
  return offer.source.provider === "travelpayouts" ? "přímý (podle Aviasales)" : "přímý (podle Google)";
}

/**
 * How old the price is, always as the concrete time of the last check
 * ("ověřeno před 9 h") — never a vague "dlouho neověřeno". Old prices are
 * marked by colour (freshness), the text stays factual.
 */
export function freshnessLabel(offer: CatalogueOffer, now: Date): { freshness: OfferFreshness; label: string } {
  const freshness = freshnessOf(offer, now);
  const relative = formatRelative(offer.lastCheckedAt, now);
  return { freshness, label: freshness === "expired" ? `Nabídka vypršela · ověřeno ${relative}` : `ověřeno ${relative}` };
}
