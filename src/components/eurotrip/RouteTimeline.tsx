import { Fragment } from "react";
import { placeName } from "@/lib/eurotrip/itinerary";
import type { EurotripItinerary, EurotripLeg } from "@/lib/eurotrip/types";
import { formatCzk, formatDayShort, formatDuration, nightsLabel, pluralCz } from "@/lib/format/czech";
import { PlaneSmallIcon } from "@/components/ui/icons";

function legNote(leg: EurotripLeg): string {
  const stops = leg.stops === undefined ? undefined : leg.stops === 0 ? "přímý let" : `${leg.stops} ${pluralCz(leg.stops, "přestup", "přestupy", "přestupů")}`;
  return [formatCzk(leg.priceCzk), leg.airline, stops, formatDuration(leg.durationMin)].filter(Boolean).join(" · ");
}

function FlightLine({ leg }: { leg: EurotripLeg }) {
  return (
    <li className="relative flex min-w-0 items-start gap-3 pb-3 pl-0.5 text-[13px] text-muted">
      <span aria-hidden className="mt-0.5 grid h-5 w-5 flex-none place-items-center text-forest">
        <PlaneSmallIcon size={14} />
      </span>
      <span className="min-w-0">
        <span className="font-semibold text-body">{formatDayShort(leg.date)}</span> · {legNote(leg)}
      </span>
    </li>
  );
}

function Place({ title, detail, home }: { title: string; detail: string; home?: boolean }) {
  return (
    <li className="relative flex min-w-0 items-start gap-3 pb-3">
      <span aria-hidden className={`mt-1 h-3.5 w-3.5 flex-none rounded-full border-2 ${home ? "border-ink bg-white" : "border-forest bg-forest"}`} style={{ marginLeft: 3, marginRight: 3 }} />
      <span className="min-w-0">
        <span className="block font-semibold leading-tight text-ink">{title}</span>
        <span className="block text-[13px] text-muted">{detail}</span>
      </span>
    </li>
  );
}

/**
 * City → city timeline with dates and nights (vertical, so it stays readable
 * on a 375 px phone). With `showFlights` every flight is listed between the places.
 */
export function RouteTimeline({ itinerary, showFlights = true }: { itinerary: EurotripItinerary; showFlights?: boolean }) {
  const { legs, stays } = itinerary;
  const last = legs[legs.length - 1];
  return (
    <ol aria-label="Trasa" className="relative m-0 list-none p-0 before:absolute before:bottom-5 before:left-[9.5px] before:top-2 before:w-px before:bg-line-strong">
      <Place title={placeName(itinerary.origin)} detail={`odlet ${formatDayShort(legs[0].date)}`} home />
      {stays.map((stay, i) => (
        <Fragment key={stay.code}>
          {showFlights && <FlightLine leg={legs[i]} />}
          <Place title={`${stay.city}, ${stay.country}`} detail={`${formatDayShort(stay.arriveDate)} – ${formatDayShort(stay.departDate)} · ${nightsLabel(stay.nights)}`} />
        </Fragment>
      ))}
      {showFlights && <FlightLine leg={last} />}
      <Place title={placeName(itinerary.returnAirport)} detail={`přílet ${formatDayShort(last.arrivalDate ?? last.date)}`} home />
    </ol>
  );
}
