import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { MissingOfferFallback } from "@/components/detail/MissingOfferFallback";
import { TripDetail } from "@/components/detail/TripDetail";
import { isExpired } from "@/lib/discovery/catalogue";
import { getOfferBySlug } from "@/lib/discovery/queries";
import { formatShortRange, nightsLabel, originGenitive } from "@/lib/format/czech";
import { tripPath, withQuery } from "@/lib/routes";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import { isOpenJawEnabled } from "@/lib/openJaw/config";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const trip = await getOfferBySlug(slug);
  // Trip offers are short-lived: shareable, but not for search-engine indexes.
  const robots = { index: false, follow: true };
  if (trip.kind !== "found") return { title: "Detail výletu", robots };
  const { offer } = trip;
  const title = `${offer.city} z ${originGenitive(offer.origin)}`;
  // No price or availability claims: shared links outlive the price.
  const description = `${offer.city}, ${offer.country} · zpáteční let z ${originGenitive(offer.origin)}, ${formatShortRange(offer.departDate, offer.returnDate)} (${nightsLabel(offer.nights)}). Aktuální cenu ověř u aerolinky.`;
  const url = tripPath(offer.id);
  return { title, description, robots, alternates: { canonical: url }, openGraph: { title: `${title} | Tripwise`, description, url, type: "website" } };
}

export default async function TripDetailPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const trip = await getOfferBySlug(slug);
  if (trip.kind === "invalid") notFound();

  const now = new Date();
  if (trip.kind === "missing") return <MissingOfferFallback publicId={trip.publicId} now={now.toISOString()} />;

  // Old or mistyped route names (e.g. a renamed city) go to the canonical slug, keeping the query.
  const canonical = tripPath(trip.offer.id);
  if (`/trips/${slug}` !== canonical) permanentRedirect(withQuery(canonical, await searchParams));

  const expired = isExpired(trip.offer, now);
  return (
    <TripDetail
      offer={trip.offer}
      photo={trip.photos[trip.offer.destinationCode]}
      now={now.toISOString()}
      liveRefresh={Boolean(getSerpApiConfig().apiKey) && process.env.SERPAPI_ENABLED !== "false"}
      openJaw={isOpenJawEnabled() && Boolean(getSerpApiConfig().apiKey) && process.env.SERPAPI_ENABLED !== "false"}
      dates={trip.dates}
      variants={trip.variants}
      priceInsights={trip.priceInsights}
      notice={
        expired
          ? "Tato nabídka už vypršela — dlouho jsme ji znovu neověřili nebo se blíží odlet. Údaje níže jsou z poslední kontroly a nemusí platit."
          : undefined
      }
    />
  );
}
