import type { AccommodationPresetId } from "@/lib/accommodation/booking";
import { nightsLabel } from "@/lib/format/czech";
import type { CatalogueOffer } from "./types";

/**
 * Per-person cost breakdown for the trip detail. Built on top of the existing
 * trip-cost estimator (flight + access to airport + destination transfer +
 * accommodation). The accommodation part is scaled by the selected style.
 * Food, entrance fees etc. are intentionally NOT estimated (no reliable data).
 */

const STYLE_MULTIPLIER: Record<AccommodationPresetId, number> = { budget: 0.75, value: 1, premium: 1.8 };
const STYLE_LABEL: Record<AccommodationPresetId, string> = { budget: "úsporně", value: "nejlepší poměr", premium: "komfort" };
const FALLBACK_NIGHTLY_CZK = 1400;

export type CostLine = { label: string; valueCzk: number; note?: string };

export type CostBreakdown = { lines: CostLine[]; perPersonCzk: number; groupCzk: number; guests: number };

export function buildCostBreakdown(offer: CatalogueOffer, preset: AccommodationPresetId, guests: number): CostBreakdown {
  const estimate = offer.costEstimate;
  const nights = offer.nights;
  const baseAccommodation = estimate?.accommodationEstimateCzk ?? FALLBACK_NIGHTLY_CZK * nights;
  const accommodation = Math.round((baseAccommodation * STYLE_MULTIPLIER[preset]) / 10) * 10;

  const lines: CostLine[] = [{ label: "Zpáteční letenka", valueCzk: offer.priceCzk }];
  if (estimate?.originAccessCostCzk !== undefined) lines.push({ label: `Cesta na letiště ${offer.origin} a zpět`, valueCzk: estimate.originAccessCostCzk });
  if (estimate?.destinationTransferCostCzk !== undefined) lines.push({ label: "Transfer z letiště v destinaci", valueCzk: estimate.destinationTransferCostCzk });
  lines.push({ label: `Ubytování (${nightsLabel(nights)} · ${STYLE_LABEL[preset]})`, valueCzk: accommodation, note: "hrubý odhad na osobu" });

  const perPersonCzk = lines.reduce((sum, line) => sum + line.valueCzk, 0);
  const safeGuests = Math.max(1, Math.round(guests));
  return { lines, perPersonCzk, groupCzk: perPersonCzk * safeGuests, guests: safeGuests };
}
