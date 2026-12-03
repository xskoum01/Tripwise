import type { Metadata } from "next";
import { MissingOfferFallback } from "@/components/detail/MissingOfferFallback";
import { TripDetail } from "@/components/detail/TripDetail";
import { isExpired } from "@/lib/discovery/catalogue";
import { getOfferById } from "@/lib/discovery/queries";
import { formatCzk, formatShortRange } from "@/lib/format/czech";
import { getSerpApiConfig } from "@/lib/serpapi/config";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const found = await getOfferById(decodeURIComponent(id));
  if (!found) return { title: "Detail výletu" };
  const { offer } = found;
  return {
    title: `${offer.city}, ${formatShortRange(offer.departDate, offer.returnDate)}`,
    description: `Zpáteční letenka z ${offer.origin} od ${formatCzk(offer.priceCzk)} (orientačně), ${offer.nights} nocí.`,
  };
}

export default async function TripDetailPage({ params }: Props) {
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);
  const now = new Date();
  const found = await getOfferById(id);

  if (!found) return <MissingOfferFallback id={id} now={now.toISOString()} />;

  const expired = isExpired(found.offer, now);
  return (
    <TripDetail
      offer={found.offer}
      photo={found.photos[found.offer.destinationCode]}
      now={now.toISOString()}
      liveRefresh={Boolean(getSerpApiConfig().apiKey) && process.env.SERPAPI_ENABLED !== "false"}
      dates={found.dates}
      variants={found.variants}
      notice={
        expired
          ? "Tato nabídka už vypršela — dlouho jsme ji znovu neověřili nebo se blíží odlet. Údaje níže jsou z poslední kontroly a nemusí platit."
          : undefined
      }
    />
  );
}
