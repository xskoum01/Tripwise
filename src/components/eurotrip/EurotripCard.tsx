import Link from "next/link";
import type { PhotoMap } from "@/lib/destinations/photos";
import { placeName, stopsTitle } from "@/lib/eurotrip/itinerary";
import { eurotripHref, freshnessText, returnAirportNote, ROLE_HINTS, ROLE_LABELS } from "@/lib/eurotrip/presentation";
import type { EurotripCard as Card, EurotripItinerary } from "@/lib/eurotrip/types";
import { formatCzk, formatShortRange, nightsLabel, originGenitive, pluralCz } from "@/lib/format/czech";
import { DestinationImage } from "@/components/trips/DestinationImage";

/** Side-by-side photos of the stops (designed placeholder where no licensed photo exists). */
export function StopPhotos({ itinerary, photos, sizes, priority }: { itinerary: EurotripItinerary; photos: PhotoMap; sizes: string; priority?: boolean }) {
  return (
    <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${itinerary.stays.length}, minmax(0, 1fr))` }}>
      {itinerary.stays.map((stay) => (
        <div key={stay.code} className="relative overflow-hidden border-r-2 border-white last:border-r-0">
          <DestinationImage photo={photos[stay.code]} city={stay.city} code={stay.code} sizes={sizes} priority={priority} className="tw-img" showLabel={false} />
          <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2.5 pb-2 pt-6 text-[13px] font-semibold text-white">{stay.city}</span>
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] font-semibold uppercase tracking-[0.04em] text-muted">{label}</dt>
      <dd className={`m-0 truncate ${strong ? "font-display text-[22px] font-bold leading-tight text-ink" : "text-[15px] font-semibold text-body"}`}>{value}</dd>
    </div>
  );
}

export function EurotripCard({ card, photos, now, priority }: { card: Card; photos: PhotoMap; now: Date; priority?: boolean }) {
  const it = card.itinerary;
  const m = it.metrics;
  const href = eurotripHref(it);
  const title = stopsTitle(it);
  return (
    <article className="tw-card relative flex h-full min-w-0 flex-col overflow-hidden rounded-[22px] bg-white text-ink shadow-soft">
      <Link href={href} aria-label={`${ROLE_LABELS[card.roles[0]]}: ${title} z ${originGenitive(it.origin)} — detail`} className="absolute inset-0 z-[1] rounded-[22px]" />
      <div className="relative aspect-[16/9] overflow-hidden bg-sand-dark">
        <StopPhotos itinerary={it} photos={photos} sizes="(max-width: 640px) 50vw, 220px" priority={priority} />
        <div className="absolute left-3 top-3 flex max-w-[calc(100%-24px)] flex-wrap gap-1.5">
          {card.roles.map((role) => (
            <span key={role} className={`rounded-full px-2.5 py-1 text-xs font-bold ${role === card.roles[0] ? "bg-forest text-white" : "bg-white/95 text-ink"}`}>
              {ROLE_LABELS[role]}
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3.5 px-[18px] pb-[18px] pt-4">
        <div>
          <h3 className="m-0 font-display text-[22px] font-bold leading-[1.15] tracking-[-0.01em]">{title}</h3>
          <p className="m-0 mt-0.5 text-sm text-muted">
            z {originGenitive(it.origin)} · {formatShortRange(it.startDate, it.endDate)} · {nightsLabel(m.totalNights)}
          </p>
          <p className="m-0 mt-1 text-[13px] text-forest-ink">{ROLE_HINTS[card.roles[0]]}</p>
        </div>
        <ol aria-label="Trasa" className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0 text-sm">
          <li className="font-semibold">{placeName(it.origin)}</li>
          {it.stays.map((stay) => (
            <li key={stay.code} className="flex items-center gap-1.5">
              <span aria-hidden className="text-muted">→</span>
              <span className="font-semibold">{stay.city}</span>
              <span className="text-muted">({nightsLabel(stay.nights)})</span>
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="text-muted">→</span>
            <span className="font-semibold">{placeName(it.returnAirport)}</span>
          </li>
        </ol>
        {returnAirportNote(it) && <p className="m-0 rounded-[10px] bg-sun-bg px-3 py-2 text-[13px] font-medium text-sun-fg">{returnAirportNote(it)}</p>}
        <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5">
          <Stat label="Letenky / os." value={formatCzk(m.flightTotalCzk)} strong />
          <Stat label="Celý výlet / os." value={`≈ ${formatCzk(m.estimatedTotalCzk)}`} strong />
          <Stat label="Země · lety" value={`${m.countries} ${pluralCz(m.countries, "země", "země", "zemí")} · ${m.flights} ${pluralCz(m.flights, "let", "lety", "letů")}`} />
          <Stat label="Návrat" value={placeName(it.returnAirport)} />
        </dl>
        <p className="m-0 mt-auto border-t border-line-soft pt-3 text-[13px] text-muted">{freshnessText(it, now)} · samostatné letenky</p>
      </div>
    </article>
  );
}
