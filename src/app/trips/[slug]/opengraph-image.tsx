import { ImageResponse } from "next/og";
import { getOfferBySlug } from "@/lib/discovery/queries";
import { formatShortRange, nightsLabel, originGenitive } from "@/lib/format/czech";
import { ShareCard } from "@/lib/branding/brandImage";

export const alt = "Výlet na Tripwise";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Share card of a trip, generated from the brand and the offer data (no third-party
 * photo, so no licence question; no price, so the card never goes stale).
 */
export default async function TripOpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const found = await getOfferBySlug(slug);
  if (found.kind !== "found") return new ImageResponse(<ShareCard headline="Výlet na Tripwise" subline="Levné lety z Česka a okolí." />, size);
  const { offer } = found;
  return new ImageResponse(
    <ShareCard headline={`${offer.city} z ${originGenitive(offer.origin)}`} subline={`${offer.country} · ${formatShortRange(offer.departDate, offer.returnDate)} · ${nightsLabel(offer.nights)}`} />,
    size,
  );
}
