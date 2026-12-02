import { formatRelative } from "@/lib/format/czech";
import { freshnessOf } from "./catalogue";
import type { CatalogueOffer, OfferFreshness } from "./types";

/**
 * Presentation rules for offer trust signals. Keeps the distinction between
 * verified live prices and indicative prices in one place.
 */

export type PriceKind = "verified" | "indicative";

export function priceKindOf(offer: CatalogueOffer): PriceKind {
  return offer.source.availabilityStatus === "verified" && offer.source.priceStatus === "live" ? "verified" : "indicative";
}

export const PRICE_KIND_SHORT: Record<PriceKind, string> = {
  verified: "Ověřená cena",
  indicative: "Orientační cena",
};

export function priceKindExplanation(offer: CatalogueOffer): string {
  if (priceKindOf(offer) === "verified") {
    return "Živá cena z ověřeného zdroje v okamžiku kontroly. I tak se může do nákupu změnit.";
  }
  if (offer.source.provider === "ryanair-unofficial") {
    return "Orientační cena z veřejného ceníku Ryanairu (neoficiální zdroj pro osobní použití). Dostupnost ani finální cenu negarantujeme — ověř je u aerolinky.";
  }
  return "Orientační cena — dostupnost ani finální cenu zdroj negarantuje. Ověř ji u aerolinky.";
}

export function freshnessLabel(offer: CatalogueOffer, now: Date): { freshness: OfferFreshness; label: string } {
  const freshness = freshnessOf(offer, now);
  const relative = formatRelative(offer.lastCheckedAt, now);
  switch (freshness) {
    case "expired":
      return { freshness, label: `Nabídka vypršela · kontrola ${relative}` };
    case "stale":
      return { freshness, label: `Dlouho neověřeno · ${relative}` };
    default:
      return { freshness, label: relative };
  }
}
