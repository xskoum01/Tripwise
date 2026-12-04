import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getCachedPhotos } from "@/lib/destinations/photoService";
import { getEurotripConfig, isEurotripLiveSearchAvailable } from "@/lib/eurotrip/config";
import { stopsTitle } from "@/lib/eurotrip/itinerary";
import { eurotripHref } from "@/lib/eurotrip/presentation";
import { getStoredEurotrip } from "@/lib/eurotrip/service";
import { isStoredExpired } from "@/lib/eurotrip/store";
import { formatShortRange, nightsLabel, originGenitive } from "@/lib/format/czech";
import { parseEurotripSlug, ROUTES, withQuery } from "@/lib/routes";
import { EurotripDetail } from "@/components/eurotrip/EurotripDetail";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

// Eurotrips are short-lived: shareable, but not for search-engine indexes.
const robots = { index: false, follow: true };

async function load(slug: string) {
  const parsed = parseEurotripSlug(slug);
  return parsed ? { id: parsed.id, stored: await getStoredEurotrip(parsed.id) } : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const found = await load(slug);
  if (!found?.stored) return { title: "Eurotrip", robots };
  const it = found.stored.itinerary;
  const title = `${stopsTitle(it)} z ${originGenitive(it.origin)}`;
  // No price claims: shared links outlive the price.
  const description = `Eurotrip z ${originGenitive(it.origin)}: ${stopsTitle(it)}, ${formatShortRange(it.startDate, it.endDate)} (${nightsLabel(it.metrics.totalNights)}). Samostatné jednosměrné letenky — cenu ověř u aerolinek.`;
  const url = eurotripHref(it);
  return { title, description, robots, alternates: { canonical: url }, openGraph: { title: `${title} | Tripwise`, description, url, type: "website" } };
}

export default async function EurotripDetailPage({ params, searchParams }: Props) {
  if (!getEurotripConfig().enabled) notFound();
  const { slug } = await params;
  const found = await load(slug);
  if (!found) notFound();

  if (!found.stored) {
    // Expired and pruned, or never stored here: say so — never show another trip instead.
    return (
      <main className="mx-auto max-w-2xl px-4 pb-24 pt-14 text-center sm:px-6">
        <h1 className="m-0 font-display text-[clamp(32px,4vw,44px)] font-bold tracking-[-0.02em]">Tento Eurotrip už nemáme</h1>
        <p className="m-0 mt-3 text-[17px] text-body">
          Trasy uchováváme jen pár dní, protože ceny jednosměrných letenek se rychle mění. Pokud sis ho uložil, najdeš jeho poslední podobu v Oblíbených. Jinak nech Tripwise
          najít novou trasu.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={ROUTES.eurotrip} className="rounded-[14px] bg-forest px-[22px] py-3.5 font-semibold text-white no-underline hover:text-white">
            Najít novou trasu
          </Link>
          <Link href={ROUTES.favorites} className="rounded-[14px] border border-line-strong bg-white px-[22px] py-3.5 font-semibold text-ink no-underline">
            Oblíbené
          </Link>
        </div>
      </main>
    );
  }

  const it = found.stored.itinerary;
  const canonical = eurotripHref(it);
  if (`${ROUTES.eurotrip}/${slug}` !== canonical) permanentRedirect(withQuery(canonical, await searchParams));

  const now = new Date();
  const photos = await getCachedPhotos(it.stays.map((s) => s.code));
  return <EurotripDetail itinerary={it} photos={photos} now={now.toISOString()} expired={isStoredExpired(found.stored, now)} liveRefresh={isEurotripLiveSearchAvailable()} />;
}
