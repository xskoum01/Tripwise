"use client";

import Link from "next/link";
import { useState } from "react";
import type { DestinationPhoto } from "@/lib/destinations/photos";
import { freshnessLabel, priceKindOf, PRICE_KIND_BADGE } from "@/lib/discovery/presentation";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { useFavourites } from "@/lib/favourites/favourites";
import { formatCzk, formatShortRange, nightsLabel, originGenitive, pluralCz } from "@/lib/format/czech";
import { CalendarIcon, ChevronDownIcon, HeartIcon, PlaneIcon, SunIcon } from "@/components/ui/icons";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { DestinationImage } from "./DestinationImage";
import { PriceInsightBadge } from "./PriceInsightBadge";
import { tripPath } from "@/lib/routes";

/**
 * "Karta výletu" from the approved design. Shared by the discovery homepage,
 * search results, favourites and the flight tracker.
 */
export function DestinationCard({
  offer,
  photo,
  now,
  priority,
  onFavouriteChange,
  otherDates,
  insight,
  notes,
}: {
  offer: CatalogueOffer;
  photo?: DestinationPhoto;
  /** Reference time for "před X h" labels (ISO) — passed from the server to avoid hydration drift. */
  now: string;
  priority?: boolean;
  onFavouriteChange?: (saved: boolean) => void;
  /**
   * Further offers for the same destination, shown on demand. Pass [] in grouped
   * grids so every card has the same footer height.
   */
  otherDates?: CatalogueOffer[];
  /** Evidence-backed price label for this offer, when there is one. */
  insight?: PriceInsight;
  /** Search-specific notes (unverified flight times, why this is only an alternative). */
  notes?: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const { isFavourite, toggle } = useFavourites();
  const saved = isFavourite(offer.id);
  const nowDate = new Date(now);
  const fresh = freshnessLabel(offer, nowDate);
  const kind = priceKindOf(offer);
  const temp = offer.weather?.maxTempC;
  const href = tripPath(offer.id);
  const aria = `${offer.city}, ${offer.country} — zpáteční letenka ${formatCzk(offer.priceCzk)}, ${formatShortRange(offer.departDate, offer.returnDate)}, otevřít detail výletu`;

  return (
    <article className="tw-card relative flex h-full flex-col overflow-hidden rounded-[22px] bg-white text-ink shadow-soft">
      <Link href={href} aria-label={aria} className="absolute inset-0 z-[1] rounded-[22px]" />
      <div className="relative aspect-[4/3] overflow-hidden bg-sand-dark">
        <DestinationImage photo={photo} city={offer.city} code={offer.destinationCode} sizes="(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 340px" priority={priority} className="tw-img" showLabel={false} />
        <span
          className={`absolute left-3.5 top-3.5 inline-flex max-w-[calc(100%-80px)] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-semibold ${
            fresh.freshness === "stale" || fresh.freshness === "expired" ? "bg-sun-bg/95 text-sun-fg" : "bg-white/95 text-ink"
          }`}
        >
          <span className={`h-1.5 w-1.5 flex-none rounded-full ${kind !== "indicative" ? "bg-forest" : "bg-[#C08A1E]"}`} />
          {/* When space is short the price kind shortens, never the time of the check. */}
          <span className="min-w-0 truncate">{PRICE_KIND_BADGE[kind]}</span>
          <span className="flex-none">· {fresh.label}</span>
        </span>
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            toggle(offer, photo);
            onFavouriteChange?.(!saved);
          }}
          aria-pressed={saved}
          aria-label={saved ? `Odebrat ${offer.city} z oblíbených` : `Uložit ${offer.city} do oblíbených`}
          className="absolute right-2 top-2 z-[2] grid h-11 w-11 place-items-center rounded-full border-0 bg-white/95 p-0 text-ink"
        >
          <HeartIcon filled={saved} size={20} />
        </button>
        {!photo && (
          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-4 text-center font-display text-[30px] font-bold tracking-[-0.02em] text-white/90">{offer.city}</span>
        )}
        <div className="absolute bottom-3 left-3 rounded-[14px] bg-white px-3 pb-[9px] pt-2 shadow-pill">
          <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted">Zpáteční letenka</div>
          <div className="font-display text-[25px] font-bold leading-[1.1] tracking-[-0.01em]">{formatCzk(offer.priceCzk)}</div>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-[18px] pb-[18px] pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="m-0 font-display text-[22px] font-bold leading-[1.15] tracking-[-0.01em]">{offer.city}</h3>
            <div className="mt-0.5 text-sm text-muted">{offer.country}</div>
          </div>
          {temp !== undefined && (
            <span
              className="inline-flex flex-none items-center gap-[5px] rounded-full bg-sun-bg px-[9px] py-[5px] text-sm font-semibold text-sun-fg"
              title={offer.weather?.confidence === "forecast" ? "Předpověď průměrné denní teploty" : "Průměrná denní teplota v tomto termínu (posledních několik let)"}
            >
              <SunIcon size={15} />
              {temp} °C
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1.5 text-sm text-body">
          <span className="flex items-center gap-2">
            <PlaneIcon size={16} className="flex-none text-muted" />Z {originGenitive(offer.origin)} ({offer.origin}) · {offer.flight.airline}
          </span>
          <span className="flex items-center gap-2">
            <CalendarIcon size={16} className="flex-none text-muted" />
            {formatShortRange(offer.departDate, offer.returnDate)} · {nightsLabel(offer.nights)}
          </span>
        </div>
        {notes && notes.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] leading-snug text-sun-fg">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {insight && <PriceInsightBadge insight={insight} />}
        <div className="mt-auto flex items-baseline justify-between gap-2 border-t border-line-soft pt-3">
          <span className="text-[13px] text-muted">Odhad celého výletu</span>
          <span className="text-base font-bold text-forest">{offer.totalTripEstimateCzk !== undefined ? `≈ ${formatCzk(offer.totalTripEstimateCzk)}` : "neznámý"}</span>
        </div>
        {otherDates && otherDates.length === 0 && (
          <div className="-mx-1 rounded-xl px-3 py-2.5 text-sm text-muted">Jediný nalezený termín</div>
        )}
        {otherDates && otherDates.length > 0 && (
          <div className="relative z-[2] -mx-1">
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-canvas px-3 py-2.5 text-sm font-semibold text-forest-dark hover:bg-forest-soft"
            >
              {expanded ? "Skrýt další termíny" : `+ ${otherDates.length} ${pluralCz(otherDates.length, "další termín", "další termíny", "dalších termínů")}`}
              <ChevronDownIcon size={16} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
            </button>
            {expanded && (
              <ul className="m-0 mt-1.5 flex list-none flex-col p-0">
                {otherDates.map((other) => (
                  <li key={other.id}>
                    <Link
                      href={tripPath(other.id)}
                      className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-ink no-underline hover:bg-canvas hover:text-ink"
                    >
                      <span>
                        {formatShortRange(other.departDate, other.returnDate)} · {nightsLabel(other.nights)}
                        <span className="text-muted"> · z {other.origin}</span>
                      </span>
                      <b className="whitespace-nowrap font-bold">{formatCzk(other.priceCzk)}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
