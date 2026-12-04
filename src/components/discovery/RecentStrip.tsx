import Image from "next/image";
import Link from "next/link";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatRelative } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";

/** "Právě nalezeno" — the most recently discovered offers. */
export function RecentStrip({ offers, photos, now, updatedLabel }: { offers: CatalogueOffer[]; photos: PhotoMap; now: string; updatedLabel: string }) {
  if (offers.length === 0) return null;
  const seen = new Set<string>();
  const recent = [...offers]
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || a.priceCzk - b.priceCzk)
    .filter((offer) => (seen.has(offer.city) ? false : (seen.add(offer.city), true)))
    .slice(0, 8);
  const nowDate = new Date(now);

  return (
    <section aria-labelledby="recent-h" className="mx-auto max-w-site px-4 pt-9 sm:px-6">
      <div className="mb-3.5 flex items-baseline justify-between gap-4">
        <h2 id="recent-h" className="m-0 flex items-center gap-2.5 text-[15px] font-semibold">
          <span className="h-2 w-2 rounded-full bg-forest" />
          Právě nalezeno
        </h2>
        <span className="text-[13px] text-muted">{updatedLabel}</span>
      </div>
      <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1.5">
        {recent.map((offer) => {
          const photo = photos[offer.destinationCode];
          return (
            <Link
              key={offer.id}
              href={tripPath(offer.id)}
              className="flex flex-none items-center gap-3 rounded-2xl border border-line bg-paper py-2 pl-2 pr-4 text-ink no-underline transition-colors hover:bg-white hover:text-ink"
            >
              <span className="relative h-[52px] w-[52px] flex-none overflow-hidden rounded-xl bg-forest">
                {photo ? (
                  <Image src={photo.src} alt="" fill sizes="52px" unoptimized={photo.kind === "wikimedia"} className="object-cover" />
                ) : (
                  <span className="grid h-full w-full place-items-center font-display text-lg font-bold text-white">{offer.destinationCode}</span>
                )}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">
                  {offer.city} <span className="font-medium text-muted">z {offer.origin}</span>
                </span>
                <span className="text-[13px] text-muted">
                  <b className="font-bold text-forest">{formatCzk(offer.priceCzk)}</b> · {formatRelative(offer.firstSeenAt, nowDate)}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
