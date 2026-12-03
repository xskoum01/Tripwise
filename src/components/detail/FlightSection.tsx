import type { CatalogueOffer } from "@/lib/discovery/types";
import { priceKindOf } from "@/lib/discovery/presentation";
import { buildComparisonLinks } from "@/lib/flights/comparisonLinks";
import type { FlightLink, ManualSearchInstructions } from "@/lib/flights/flightLink";
import { dateOf, formatDayShort, formatDuration, formatRelative, originName, timeOf } from "@/lib/format/czech";
import type { FlightSegment } from "@/lib/search/types";
import { BellIcon, ChevronDownIcon, ExternalIcon } from "@/components/ui/icons";
import { CopyButton } from "./CopyButton";
import { BookingOptions, RefreshPriceButton } from "./LiveFlightActions";

type Leg = { kind: "Tam" | "Zpět"; date: string; dep?: string; arr?: string; from: string; to: string; duration?: string; numbers: string; stops: number; known: boolean };

function legOf(kind: Leg["kind"], segments: FlightSegment[], fallbackDate: string, fallbackTime: string, fromLabel: string, toLabel: string): Leg {
  const first = segments[0];
  const last = segments[segments.length - 1];
  const declared = segments.every((s) => s.durationMinutes !== undefined) ? segments.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) : undefined;
  return {
    kind,
    date: formatDayShort(dateOf(first?.departureDateTime) ?? fallbackDate),
    dep: timeOf(first?.departureDateTime) ?? (fallbackTime || undefined),
    // Arrival equal to departure means the provider did not send an arrival time.
    arr: last && last.arrivalDateTime !== first?.departureDateTime ? timeOf(last.arrivalDateTime) : undefined,
    from: fromLabel,
    to: toLabel,
    duration: formatDuration(declared),
    numbers: segments.map((s) => s.flightNumber).filter(Boolean).join(" + "),
    stops: Math.max(0, segments.length - 1),
    known: segments.length > 0,
  };
}

export function FlightSection({
  offer,
  link,
  instructions,
  now,
  watched,
  onToggleWatch,
  adults,
  liveRefresh,
}: {
  offer: CatalogueOffer;
  link: FlightLink;
  instructions: ManualSearchInstructions;
  now: Date;
  watched: boolean;
  onToggleWatch: () => void;
  adults: number;
  /** SerpApi available → "Aktualizovat cenu" and booking options for this exact trip. */
  liveRefresh: boolean;
}) {
  const completeness = offer.flight.completeness ?? "complete";
  const originLabel = `${originName(offer.origin)} (${offer.origin})`;
  const destLabel = `${offer.city} (${offer.destinationCode})`;
  const legs = [
    legOf("Tam", offer.flight.outbound, offer.departDate, offer.flight.departureTime, originLabel, destLabel),
    legOf("Zpět", offer.flight.inbound, offer.returnDate, offer.flight.returnTime, destLabel, originLabel),
  ];
  const kind = priceKindOf(offer);
  const baggage = offer.flight.baggageIncluded?.includes("backpack") ? "v ceně jen malé zavazadlo pod sedadlo" : undefined;

  return (
    <section aria-labelledby="flight-h">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="flight-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
          Let
        </h2>
        <span className="text-sm text-muted">{[link.airlineName, baggage].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="overflow-hidden rounded-[22px] border border-line bg-white">
        {legs.map((leg) => (
          <div key={leg.kind} className="flex flex-wrap items-center gap-x-7 gap-y-4 border-b border-line-soft px-6 py-[22px]">
            <div className="flex-[0_0_120px]">
              <div className="text-xs font-bold uppercase tracking-[0.06em] text-forest">{leg.kind}</div>
              <div className="mt-1 font-semibold">{leg.date}</div>
            </div>
            <div className="flex min-w-0 flex-[1_1_300px] items-center gap-4">
              <div>
                <div className="font-display text-[28px] font-bold">{leg.dep ?? "—"}</div>
                <div className="text-sm text-muted">{leg.from}</div>
              </div>
              <div className="flex min-w-[80px] flex-1 flex-col items-center gap-1">
                <span className="text-[13px] text-muted">{leg.duration ?? " "}</span>
                <span className="h-0.5 w-full" style={{ background: "repeating-linear-gradient(90deg, #C9C1B1 0 6px, transparent 6px 11px)" }} />
                <span className="text-[13px] font-semibold text-forest">{!leg.known ? (offer.flight.direct ? "Přímý (podle Google)" : "—") : leg.stops === 0 ? (offer.flight.direct ? "Přímý" : "—") : `${leg.stops} přestup`}</span>
              </div>
              <div className="text-right">
                <div className="font-display text-[28px] font-bold">{leg.arr ?? "—"}</div>
                <div className="text-sm text-muted">{leg.to}</div>
              </div>
            </div>
            <div className="flex-none text-sm text-muted">{leg.known ? leg.numbers || "číslo letu neznámé" : leg.kind === "Zpět" && completeness === "outbound-only" ? "zpáteční let nevybrán" : "časy zatím neznáme"}</div>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3 bg-paper px-6 py-5">
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tw-btn inline-flex items-center gap-2.5 rounded-[14px] bg-forest px-5 py-[15px] text-base font-semibold text-white no-underline hover:text-white"
          >
            {link.tier === "exact" ? "Otevřít nabídku" : link.tier === "search" ? "Otevřít let na webu aerolinky" : link.tier === "google" ? "Otevřít na Google Flights" : `Otevřít web ${link.airlineName}`}
            <ExternalIcon size={16} />
          </a>
          <button
            type="button"
            onClick={onToggleWatch}
            aria-pressed={watched}
            className={`tw-btn inline-flex items-center gap-2 rounded-[14px] border px-[18px] py-3.5 text-base font-semibold text-ink ${watched ? "border-forest bg-forest-soft" : "border-line-strong bg-white"}`}
          >
            <BellIcon size={18} />
            {watched ? "Cenu sledujeme" : "Hlídat cenu"}
          </button>
          {!liveRefresh && (
            <span className="text-[13px] text-muted">
              {kind === "verified" ? "Ověřená cena" : kind === "current" ? "Aktuální cena" : "Orientační cena"} zjištěná {formatRelative(offer.lastCheckedAt, now)} — před nákupem ji ověř.
            </span>
          )}
        </div>
        {liveRefresh && (
          <div className="flex flex-wrap items-start gap-4 border-t border-line-soft bg-white px-6 py-5">
            <RefreshPriceButton offer={offer} />
            {completeness === "complete" && <BookingOptions offer={offer} />}
          </div>
        )}
      </div>
      {completeness !== "complete" && (
        <p className="m-0 mt-3 rounded-[18px] bg-sun-bg px-5 py-3.5 text-[15px] text-sun-fg">
          {completeness === "price-only"
            ? "Tuto cenu jsme našli v Google Travel Explore — časy a čísla letů zatím neznáme."
            : "Známe let tam; konkrétní zpáteční let zatím nebyl vybrán."}{" "}
          {liveRefresh ? "Tlačítkem „Aktualizovat cenu“ je zjistíš pro přesně tento termín." : "Ověř je u aerolinky nebo na Google Flights."}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[18px] border border-line bg-white px-5 py-3.5">
        <span className="mr-1 text-sm font-semibold text-body">Porovnat cenu jinde:</span>
        {buildComparisonLinks({ origin: offer.origin, destination: offer.destinationCode, departDate: offer.departDate, returnDate: offer.returnDate, adults }).map((item) => (
          <a
            key={item.name}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-paper px-3 py-1.5 text-sm font-semibold text-ink no-underline hover:border-ink"
          >
            {item.name}
            <ExternalIcon size={13} />
          </a>
        ))}
      </div>

      <details className="mt-3 rounded-[18px] border border-line bg-white px-5" open={link.tier === "homepage"}>
        <summary className="flex min-h-6 items-center justify-between gap-3 py-4 font-semibold">
          {link.tier === "homepage" ? "Jak najít tento let ručně" : "Odkaz nefunguje? Návod na ruční hledání"}
          <ChevronDownIcon />
        </summary>
        <ol className="m-0 mb-4 flex flex-col gap-2 pl-5 text-[15px] leading-[1.55] text-body">
          {instructions.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="mb-5 flex flex-wrap items-start gap-3">
          <pre className="m-0 min-w-0 flex-[1_1_320px] overflow-x-auto whitespace-pre-wrap rounded-xl bg-paper p-3.5 font-sans text-sm leading-relaxed text-body">{instructions.copyText}</pre>
          <CopyButton text={instructions.copyText} label="Zkopírovat údaje o letu" />
        </div>
      </details>
    </section>
  );
}
