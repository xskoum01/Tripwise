import type { CatalogueOffer } from "@/lib/discovery/types";
import { directHintLabel, freshnessLabel, priceKindOf, priceOnlySourceName, PRICE_KIND_SHORT } from "@/lib/discovery/presentation";
import { buildComparisonLinks } from "@/lib/flights/comparisonLinks";
import type { BookingPlan, DirectionBooking } from "@/lib/flights/bookingPlan";
import type { FlightFallback, FlightLink } from "@/lib/flights/flightLink";
import { arrivalDayOffset, dayOffsetLabel, journeyDurationMinutes } from "@/lib/flights/journey";
import { czechAirlineNames, dateOf, formatCzk, formatDayShort, formatDuration, originName, pluralCz, timeOf } from "@/lib/format/czech";
import type { FlightSegment } from "@/lib/search/types";
import { ChevronDownIcon, ExternalIcon } from "@/components/ui/icons";
import { RefreshPriceButton } from "./LiveFlightActions";

type Leg = {
  kind: "Tam" | "Zpět";
  date: string;
  dep?: string;
  arr?: string;
  /** "+1 den" when the direction lands on a later calendar day (local time). */
  arrDay?: string;
  from: string;
  to: string;
  via: string[];
  duration?: string;
  numbers: string;
  carriers: string;
  stops: number;
  known: boolean;
};

function legOf(kind: Leg["kind"], segments: FlightSegment[], fallback: { date: string; time: string; from: string; to: string }, airport: (code: string) => string): Leg {
  const first = segments[0];
  const last = segments[segments.length - 1];
  return {
    kind,
    date: formatDayShort(dateOf(first?.departureDateTime) ?? fallback.date),
    dep: timeOf(first?.departureDateTime) ?? (fallback.time || undefined),
    // Arrival equal to departure means the provider did not send an arrival time.
    arr: last && last.arrivalDateTime !== first?.departureDateTime ? timeOf(last.arrivalDateTime) : undefined,
    arrDay: dayOffsetLabel(arrivalDayOffset(segments)),
    from: airport(first?.origin ?? fallback.from),
    to: airport(last?.destination ?? fallback.to),
    via: segments.slice(0, -1).map((s) => s.destination),
    // Door to door, layovers included — not the airborne time alone.
    duration: formatDuration(journeyDurationMinutes(segments)),
    numbers: segments.map((s) => s.flightNumber).filter(Boolean).join(" + "),
    carriers: [...new Set(segments.map((s) => s.carrierName).filter((c): c is string => Boolean(c)))].join(" + "),
    stops: Math.max(0, segments.length - 1),
    known: segments.length > 0,
  };
}

/** Primary flight action — the airline (or Google Flights when that is where the link goes). */
function openLabel(link: FlightLink): string {
  return link.tier === "google" ? "Otevřít na Google Flights" : `Otevřít u ${link.airlineName}`;
}

function LegRow({ leg, airline, directHint, missingNote, booking }: { leg: Leg; airline: string; directHint?: string; missingNote?: string; booking?: DirectionBooking }) {
  const connection = !leg.known ? directHint : leg.stops === 0 ? "přímý let" : `${leg.stops} ${pluralCz(leg.stops, "přestup", "přestupy", "přestupů")} · ${leg.via.join(", ")}`;
  const details = [leg.carriers ? czechAirlineNames(leg.carriers) : airline, leg.numbers].filter(Boolean).join(" · ");
  return (
    <div className="border-b border-line-soft px-5 py-5 sm:px-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-2.5">
          <span className="text-xs font-bold uppercase tracking-[0.08em] text-forest">{leg.kind}</span>
          <span className="font-semibold">{leg.date}</span>
        </div>
        <span className="text-sm text-muted">{missingNote ?? details}</span>
      </div>
      <div className="flex items-center gap-3 sm:gap-5">
        <div className="min-w-0">
          <div className="font-display text-[28px] font-bold leading-none">{leg.dep ?? "—"}</div>
          <div className="mt-1.5 text-sm text-muted">{leg.from}</div>
        </div>
        <div className="flex min-w-[64px] flex-1 flex-col items-center gap-1 text-center">
          <span className="text-[13px] text-muted">{leg.duration ?? "\u00a0"}</span>
          <span aria-hidden className="relative h-px w-full bg-line-strong">
            <span className="absolute -top-[3px] left-0 h-[7px] w-[7px] rounded-full border border-line-strong bg-white" />
            <span className="absolute -top-[3px] right-0 h-[7px] w-[7px] rounded-full bg-line-strong" />
          </span>
          <span className="text-[13px] font-semibold text-forest">{connection ?? "\u00a0"}</span>
        </div>
        <div className="min-w-0 text-right">
          <div className="font-display text-[28px] font-bold leading-none">
            {leg.arr ?? "—"}
            {leg.arrDay && (
              <sup className="ml-1 align-super font-sans text-xs font-bold tracking-normal text-sun-fg" title="Přílet v jiný den, než je odlet">
                {leg.arrDay}
              </sup>
            )}
          </div>
          <div className="mt-1.5 text-sm text-muted">{leg.to}</div>
        </div>
      </div>
      {booking && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <a
            href={booking.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tw-btn inline-flex items-center gap-2 whitespace-nowrap rounded-[12px] border border-line-strong bg-white px-3.5 py-2 text-[15px] font-semibold text-ink no-underline hover:border-ink hover:text-ink"
          >
            {booking.cta}
            <ExternalIcon size={14} />
          </a>
          <span className="text-[13px] text-muted">{booking.note}</span>
        </div>
      )}
    </div>
  );
}

export function FlightSection({
  offer,
  plan,
  fallback,
  now,
  adults,
  liveRefresh,
}: {
  offer: CatalogueOffer;
  plan: BookingPlan;
  fallback: FlightFallback;
  now: Date;
  adults: number;
  /** SerpApi available → "Aktualizovat cenu" and booking options for this exact trip. */
  liveRefresh: boolean;
}) {
  const completeness = offer.flight.completeness ?? "complete";
  const airport = (code: string) => {
    const name = code === offer.destinationCode ? offer.city : originName(code);
    return name === code ? code : `${name} (${code})`;
  };
  const legs = [
    legOf("Tam", offer.flight.outbound, { date: offer.departDate, time: offer.flight.departureTime, from: offer.origin, to: offer.destinationCode }, airport),
    legOf("Zpět", offer.flight.inbound, { date: offer.returnDate, time: offer.flight.returnTime, from: offer.destinationCode, to: offer.origin }, airport),
  ];
  const kind = priceKindOf(offer);
  const fresh = freshnessLabel(offer, now);
  const baggage = offer.flight.baggageIncluded?.includes("backpack") ? "V ceně jen malé zavazadlo pod sedadlo." : undefined;
  const split = plan.kind === "split" ? plan : undefined;
  const comparison = buildComparisonLinks({ origin: offer.origin, destination: offer.destinationCode, departDate: offer.departDate, returnDate: offer.returnDate, adults });

  return (
    <section aria-labelledby="flight-h">
      <h2 id="flight-h" className="m-0 mb-4 font-display text-[30px] font-bold tracking-[-0.02em]">
        Tvůj let
      </h2>
      <div className="overflow-hidden rounded-[22px] border border-line bg-white">
        {legs.map((leg) => (
          <LegRow
            key={leg.kind}
            leg={leg}
            airline={plan.kind === "single" ? plan.link.airlineName : ""}
            // Only a price-only source (Explore, Aviasales cache) says "direct" for a trip whose legs we do not know yet.
            directHint={offer.flight.direct && completeness === "price-only" ? directHintLabel(offer) : undefined}
            missingNote={leg.known ? undefined : leg.kind === "Zpět" && completeness === "outbound-only" ? "zpáteční let zatím nevybrán" : "časy a čísla letů zatím neznáme"}
            booking={split?.directions.find((d) => d.label === leg.kind)}
          />
        ))}
        {offer.airportNote && <p className="m-0 border-b border-line-soft px-5 py-3 text-sm text-muted sm:px-6">{offer.airportNote}</p>}

        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 bg-paper px-5 py-5 sm:px-6">
          <div>
            <div className="text-[13px] font-semibold text-muted">Zpáteční letenka / os.</div>
            <div className="font-display text-[34px] font-bold leading-[1.1] tracking-[-0.02em]">{formatCzk(offer.priceCzk)}</div>
            <div className={`mt-0.5 text-[13px] ${fresh.freshness === "stale" || fresh.freshness === "expired" ? "font-semibold text-sun-fg" : "text-muted"}`}>
              {PRICE_KIND_SHORT[kind]} · {fresh.freshness === "stale" || fresh.freshness === "expired" ? fresh.label : `zjištěno ${fresh.label}`}
              {baggage ? ` · ${baggage}` : ""}
            </div>
          </div>
          {liveRefresh && <RefreshPriceButton offer={offer} />}
        </div>

        {split ? (
          <div className="border-t border-line-soft px-5 py-4 sm:px-6">
            <p className="m-0 text-[15px] text-body">
              Tam a zpět letí různé aerolinky – letenky proto nejspíš koupíš zvlášť (odkazy jsou u jednotlivých letů). Cena výše platí za celou cestu, ceny jednotlivých
              letů neznáme. Společný nákup může nabídnout Google Flights.
            </p>
            <a
              href={split.combined.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-2 text-[15px] font-semibold text-forest no-underline hover:underline"
            >
              {split.combined.cta}
              <ExternalIcon size={14} />
            </a>
          </div>
        ) : (
          plan.kind === "single" && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line-soft px-5 py-4 sm:px-6">
              <a
                href={plan.link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="tw-btn inline-flex flex-1 items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] bg-forest px-5 py-[15px] text-base font-semibold text-white no-underline hover:text-white sm:flex-none"
              >
                {openLabel(plan.link)}
                <ExternalIcon size={16} />
              </a>
            </div>
          )
        )}
      </div>

      {completeness !== "complete" && (
        <p className="m-0 mt-3 rounded-[18px] bg-sun-bg px-5 py-3.5 text-[15px] text-sun-fg">
          {completeness === "price-only"
            ? `Tuto cenu jsme našli v ${priceOnlySourceName(offer)} — časy a čísla letů zatím neznáme.`
            : "Známe let tam; konkrétní zpáteční let zatím nebyl vybrán."}{" "}
          {liveRefresh ? "Tlačítkem „Aktualizovat cenu“ je zjistíš pro přesně tento termín." : "Ověř je u aerolinky nebo na Google Flights."}
        </p>
      )}

      <div className="mt-3 rounded-[18px] border border-line bg-white">
        <details className="group/compare px-5">
          <summary className="flex min-h-6 cursor-pointer list-none items-center justify-between gap-3 py-4 font-semibold [&::-webkit-details-marker]:hidden">
            Porovnat cenu letenky
            <ChevronDownIcon className="transition-transform group-open/compare:rotate-180" />
          </summary>
          <div className="flex flex-wrap items-center gap-2 pb-5">
            {comparison.map((item) => (
              <a
                key={item.name}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong bg-paper px-3 py-1.5 text-sm font-semibold text-ink no-underline hover:border-ink"
              >
                {item.name}
                <ExternalIcon size={13} />
              </a>
            ))}
          </div>
        </details>

        <details className="group border-t border-line-soft px-5" open={plan.kind === "single" && plan.link.tier === "homepage"}>
          <summary className="flex min-h-6 cursor-pointer list-none items-center justify-between gap-3 py-4 font-semibold [&::-webkit-details-marker]:hidden">
            Nefunguje rezervační odkaz?
            <ChevronDownIcon className="transition-transform group-open:rotate-180" />
          </summary>
          <div className="pb-5">
            <p className="m-0 mb-3 text-sm text-muted">Tyto údaje zadej na webu aerolinky:</p>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[15px]">
              <dt className="text-muted">Trasa</dt>
              <dd className="m-0 font-semibold">
                {fallback.from} → {fallback.to}
              </dd>
              {fallback.legs.map((leg) => (
                <div key={leg.label} className="contents">
                  <dt className="text-muted">{leg.label}</dt>
                  <dd className="m-0 font-semibold">{[leg.date, leg.time, leg.flightNumbers].filter(Boolean).join(" · ")}</dd>
                </div>
              ))}
              <dt className="text-muted">Cestující</dt>
              <dd className="m-0 font-semibold">{fallback.passengers}</dd>
            </dl>
            {fallback.airlineLink && (
              <a
                href={fallback.airlineLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="tw-btn mt-4 inline-flex items-center gap-2 rounded-[14px] border border-line-strong bg-white px-4 py-3 text-[15px] font-semibold text-ink no-underline hover:text-ink"
              >
                {fallback.airlineLink.label}
                <ExternalIcon size={14} />
              </a>
            )}
            {fallback.airlineLink?.prefilled && <p className="m-0 mt-2 text-[13px] text-muted">Trasa, termín a počet cestujících budou předvyplněné.</p>}
          </div>
        </details>
      </div>
    </section>
  );
}
