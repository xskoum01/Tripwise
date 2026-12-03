import type { CatalogueOffer } from "@/lib/discovery/types";
import { freshnessLabel, priceKindOf, PRICE_KIND_SHORT } from "@/lib/discovery/presentation";
import { buildComparisonLinks } from "@/lib/flights/comparisonLinks";
import type { FlightFallback, FlightLink } from "@/lib/flights/flightLink";
import { czechAirlineNames, dateOf, formatCzk, formatDayShort, formatDuration, originName, pluralCz, timeOf } from "@/lib/format/czech";
import type { FlightSegment } from "@/lib/search/types";
import { BellIcon, ChevronDownIcon, ExternalIcon } from "@/components/ui/icons";
import { BookingOptions, RefreshPriceButton } from "./LiveFlightActions";

type Leg = {
  kind: "Tam" | "Zpět";
  date: string;
  dep?: string;
  arr?: string;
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
  const declared = segments.every((s) => s.durationMinutes !== undefined) ? segments.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) : undefined;
  return {
    kind,
    date: formatDayShort(dateOf(first?.departureDateTime) ?? fallback.date),
    dep: timeOf(first?.departureDateTime) ?? (fallback.time || undefined),
    // Arrival equal to departure means the provider did not send an arrival time.
    arr: last && last.arrivalDateTime !== first?.departureDateTime ? timeOf(last.arrivalDateTime) : undefined,
    from: airport(first?.origin ?? fallback.from),
    to: airport(last?.destination ?? fallback.to),
    via: segments.slice(0, -1).map((s) => s.destination),
    duration: formatDuration(declared),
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

function LegRow({ leg, airline, directHint, missingNote }: { leg: Leg; airline: string; directHint: boolean; missingNote?: string }) {
  const connection = !leg.known ? (directHint ? "přímý (podle Google)" : undefined) : leg.stops === 0 ? "přímý let" : `${leg.stops} ${pluralCz(leg.stops, "přestup", "přestupy", "přestupů")} · ${leg.via.join(", ")}`;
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
          <div className="font-display text-[28px] font-bold leading-none">{leg.arr ?? "—"}</div>
          <div className="mt-1.5 text-sm text-muted">{leg.to}</div>
        </div>
      </div>
    </div>
  );
}

export function FlightSection({
  offer,
  link,
  fallback,
  now,
  watched,
  onToggleWatch,
  adults,
  liveRefresh,
}: {
  offer: CatalogueOffer;
  link: FlightLink;
  fallback: FlightFallback;
  now: Date;
  watched: boolean;
  onToggleWatch: () => void;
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
            airline={link.airlineName}
            // Only Google Travel Explore says "direct" for a trip whose legs we do not know yet.
            directHint={offer.flight.direct && completeness === "price-only"}
            missingNote={leg.known ? undefined : leg.kind === "Zpět" && completeness === "outbound-only" ? "zpáteční let zatím nevybrán" : "časy a čísla letů zatím neznáme"}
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

        <div className="flex flex-wrap items-center gap-3 border-t border-line-soft px-5 py-4 sm:px-6">
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tw-btn inline-flex flex-1 items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] bg-forest px-5 py-[15px] text-base font-semibold text-white no-underline hover:text-white sm:flex-none"
          >
            {openLabel(link)}
            <ExternalIcon size={16} />
          </a>
          <button
            type="button"
            onClick={onToggleWatch}
            aria-pressed={watched}
            className={`tw-btn inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold text-ink ${watched ? "border-forest bg-forest-soft" : "border-line-strong bg-white"}`}
          >
            <BellIcon size={16} />
            {watched ? "Cenu hlídáme" : "Hlídat cenu"}
          </button>
        </div>
      </div>

      {completeness !== "complete" && (
        <p className="m-0 mt-3 rounded-[18px] bg-sun-bg px-5 py-3.5 text-[15px] text-sun-fg">
          {completeness === "price-only"
            ? "Tuto cenu jsme našli v Google Travel Explore — časy a čísla letů zatím neznáme."
            : "Známe let tam; konkrétní zpáteční let zatím nebyl vybrán."}{" "}
          {liveRefresh ? "Tlačítkem „Aktualizovat cenu“ je zjistíš pro přesně tento termín." : "Ověř je u aerolinky nebo na Google Flights."}
        </p>
      )}

      <details className="group mt-3 rounded-[18px] border border-line bg-white px-5">
        <summary className="flex min-h-6 cursor-pointer list-none items-center justify-between gap-3 py-4 font-semibold [&::-webkit-details-marker]:hidden">
          Další rezervační možnosti
          <ChevronDownIcon className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-4 pb-5">
          {liveRefresh && completeness === "complete" && <BookingOptions offer={offer} />}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-semibold text-body">Porovnat:</span>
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
        </div>
      </details>

      <details className="group mt-3 rounded-[18px] border border-line bg-white px-5" open={link.tier === "homepage"}>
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
    </section>
  );
}
