import Link from "next/link";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { FeaturedPick } from "@/lib/discovery/browse";
import { formatCzk, formatShortRange, nightsLabel, originGenitive } from "@/lib/format/czech";
import { DestinationImage } from "@/components/trips/DestinationImage";

function meta(pick: FeaturedPick, withOrigin: boolean) {
  const { offer } = pick;
  return [
    withOrigin ? `${offer.country} · z ${originGenitive(offer.origin)}` : undefined,
    formatShortRange(offer.departDate, offer.returnDate),
    nightsLabel(offer.nights),
    offer.weather?.maxTempC !== undefined ? `${offer.weather.maxTempC} °C` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Úlovky týdne" — one large and two smaller photo tiles. */
export function FeaturedOffers({ picks, photos }: { picks: FeaturedPick[]; photos: PhotoMap }) {
  if (picks.length < 3) return null;
  const [main, ...side] = picks;

  return (
    <section aria-labelledby="feat-h" className="mx-auto max-w-site px-4 pt-16 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="m-0 mb-1.5 text-sm font-semibold uppercase tracking-[0.08em] text-forest">Úlovky týdne</p>
          <h2 id="feat-h" className="m-0 font-display text-[clamp(30px,3.4vw,44px)] font-bold tracking-[-0.02em]">
            Výlety, které stojí za to stihnout
          </h2>
        </div>
        <a href="#katalog" className="inline-block py-2.5 text-[15px] font-semibold text-forest">
          Zobrazit všechny →
        </a>
      </div>
      <div className="flex flex-wrap gap-5">
        <Link
          href={`/vylet/${encodeURIComponent(main.offer.id)}`}
          className="tw-tile relative flex min-h-[420px] flex-[2_1_460px] items-end overflow-hidden rounded-3xl bg-night text-white no-underline hover:text-white sm:min-h-[540px]"
        >
          <DestinationImage photo={photos[main.offer.destinationCode]} city={main.offer.city} code={main.offer.destinationCode} sizes="(max-width: 900px) 100vw, 860px" className="tw-img" showLabel={false} />
          <span className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(12,20,16,0) 45%, rgba(12,20,16,0.68) 100%)" }} />
          <span className="absolute left-[18px] top-[18px] rounded-full bg-white px-3 py-[7px] text-[13px] font-semibold text-ink">{main.tag}</span>
          <span className="relative flex w-full flex-wrap items-end justify-between gap-4 p-7">
            <span className="flex flex-col gap-1.5">
              <span className="font-display text-[40px] font-bold leading-none tracking-[-0.02em]">{main.offer.city}</span>
              <span className="text-base text-[#F1EFEA]">{meta(main, true)}</span>
            </span>
            <span className="flex flex-col items-end gap-0.5">
              <span className="text-[13px] text-[#F1EFEA]">Zpáteční letenka</span>
              <span className="font-display text-[38px] font-bold leading-none">{formatCzk(main.offer.priceCzk)}</span>
              {main.offer.totalTripEstimateCzk !== undefined && <span className="text-sm text-[#F1EFEA]">celý výlet ≈ {formatCzk(main.offer.totalTripEstimateCzk)}</span>}
            </span>
          </span>
        </Link>
        <div className="flex flex-[1_1_340px] flex-col gap-5">
          {side.map((pick) => (
            <Link
              key={pick.offer.id}
              href={`/vylet/${encodeURIComponent(pick.offer.id)}`}
              className="tw-tile relative flex min-h-[260px] flex-[1_1_260px] items-end overflow-hidden rounded-3xl bg-night text-white no-underline hover:text-white"
            >
              <DestinationImage photo={photos[pick.offer.destinationCode]} city={pick.offer.city} code={pick.offer.destinationCode} sizes="(max-width: 900px) 100vw, 440px" className="tw-img" showLabel={false} />
              <span className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(12,20,16,0) 35%, rgba(12,20,16,0.7) 100%)" }} />
              <span className="absolute left-4 top-4 rounded-full bg-white px-[11px] py-1.5 text-[13px] font-semibold text-ink">{pick.tag}</span>
              <span className="relative flex w-full items-end justify-between gap-3 p-[22px]">
                <span>
                  <span className="block font-display text-[28px] font-bold">{pick.offer.city}</span>
                  <span className="text-[15px] text-[#F1EFEA]">{meta(pick, false)}</span>
                </span>
                <span className="font-display text-[28px] font-bold">{formatCzk(pick.offer.priceCzk)}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
