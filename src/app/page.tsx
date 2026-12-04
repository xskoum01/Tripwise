import type { Metadata } from "next";
import { DiscoveryCatalogue } from "@/components/discovery/DiscoveryCatalogue";
import { DiscoveryHero } from "@/components/discovery/DiscoveryHero";
import { FeaturedOffers } from "@/components/discovery/FeaturedOffers";
import { EmptyCatalogue, HowItWorks, WatchCta } from "@/components/discovery/HomeSections";
import { LongHaulSection } from "@/components/discovery/LongHaulSection";
import { RecentStrip } from "@/components/discovery/RecentStrip";
import { RefreshCatalogueButton } from "@/components/discovery/RefreshCatalogueButton";
import { WatchAutoCheck } from "@/components/watch/WatchAutoCheck";
import { isHighlightWorthy, longHaulHighlights, pickFeatured } from "@/lib/discovery/browse";
import { getCatalogueSnapshot } from "@/lib/discovery/queries";
import { formatRelative, fromWithNumber, pluralCz } from "@/lib/format/czech";

// The page reads the stored catalogue on every request (cheap file read).
// It never triggers provider searches — refreshing is a separate, explicit action.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Tripwise – Objevuj svět výhodně" }, alternates: { canonical: "/" } };

export default async function DiscoverPage() {
  const snapshot = await getCatalogueSnapshot();
  const now = new Date(snapshot.generatedAt);
  const { offers, photos, lastScan, scanAvailability } = snapshot;
  const airports = new Set(offers.map((offer) => offer.origin)).size;
  const lastCheck = offers.reduce<string | undefined>((latest, offer) => (!latest || offer.lastCheckedAt > latest ? offer.lastCheckedAt : latest), undefined);
  const updatedLabel = lastCheck ? `Poslední kontrola ${formatRelative(lastCheck, now)}` : "Zatím bez kontroly";

  const highlightable = offers.filter(isHighlightWorthy);
  const eyebrow =
    offers.length > 0
      ? `V katalogu je ${offers.length} ${pluralCz(offers.length, "aktuální nabídka", "aktuální nabídky", "aktuálních nabídek")} ${fromWithNumber(airports)} ${airports} ${pluralCz(airports, "letiště", "letišť", "letišť")}`
      : "Katalog čeká na první objevování";

  return (
    <main>
      <DiscoveryHero eyebrow={eyebrow} />
      {offers.length === 0 ? (
        <EmptyCatalogue allowed={scanAvailability.allowed} disabledReason={scanAvailability.reason} running={snapshot.scanRunning} />
      ) : (
        <>
          <RecentStrip offers={highlightable.length >= 5 ? highlightable : offers} photos={photos} now={snapshot.generatedAt} updatedLabel={updatedLabel} />
          <FeaturedOffers picks={pickFeatured(offers, now, (code) => Boolean(photos[code]))} photos={photos} />
          <LongHaulSection groups={longHaulHighlights(offers)} photos={photos} now={snapshot.generatedAt} priceInsights={snapshot.priceInsights} />
          <DiscoveryCatalogue offers={offers} photos={photos} now={snapshot.generatedAt} priceInsights={snapshot.priceInsights} />
          {/* Watch rules are checked against the offers already on this page (no extra request). */}
          <WatchAutoCheck offers={offers} />
          <div className="mx-auto mt-8 flex max-w-site flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
            <p className="m-0 max-w-xl text-sm text-muted">
              Katalog obsahuje skutečné ceny z automatického objevování i z tvých hledání. Nabídky, které jsme delší dobu znovu neověřili, se automaticky skryjí.
              {lastScan && ` Poslední objevování ${formatRelative(lastScan.finishedAt, now)}.`}
            </p>
            <RefreshCatalogueButton allowed={scanAvailability.allowed} disabledReason={scanAvailability.reason} running={snapshot.scanRunning} />
          </div>
        </>
      )}
      <HowItWorks />
      <WatchCta />
    </main>
  );
}
