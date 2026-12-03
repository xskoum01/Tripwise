"use client";

import Link from "next/link";
import { useState } from "react";
import { priceKindOf } from "@/lib/discovery/presentation";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { resolveFlightLink } from "@/lib/flights/flightLink";
import { formatCzk, formatDayShort, formatRelative, nightsLabel, originGenitive, pluralCz, timeOf } from "@/lib/format/czech";
import { ExternalIcon } from "@/components/ui/icons";

const VISIBLE = 8;

function linkLabel(tier: ReturnType<typeof resolveFlightLink>["tier"], airline: string): string {
  if (tier === "exact") return `Koupit u ${airline}`;
  if (tier === "google") return "Google Flights";
  if (tier === "homepage") return `Web ${airline}`;
  return `Otevřít u ${airline}`;
}

/**
 * "Termíny do …" — every currently known date for this destination, one under
 * another. Each row opens the airline directly for that exact date (pre-filled
 * route, dates and travellers) or that date's own detail. Data comes from the
 * catalogue only, so showing the list costs no API credits.
 */
export function DateOptions({ city, dates, currentId, adults, now }: { city: string; dates: CatalogueOffer[]; currentId: string; adults: number; now: Date }) {
  const [showAll, setShowAll] = useState(false);
  if (dates.length < 2) return null;

  const cheapest = Math.min(...dates.map((d) => d.priceCzk));
  const visible = showAll ? dates : dates.slice(0, VISIBLE);

  return (
    <section aria-labelledby="dates-h">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="dates-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
          Nalezené termíny
        </h2>
        <span className="text-sm text-muted">
          {city} · {dates.length} {pluralCz(dates.length, "termín", "termíny", "termínů")} · cena za osobu, zpáteční letenka
        </span>
      </div>
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-[22px] border border-line bg-white p-0">
        {visible.map((offer) => {
          const current = offer.id === currentId;
          const link = resolveFlightLink(offer, adults);
          const kind = priceKindOf(offer);
          const out = offer.flight.outbound[0];
          const back = offer.flight.inbound[0];
          const outTimes = out ? `${timeOf(out.departureDateTime)} → ${timeOf(offer.flight.outbound[offer.flight.outbound.length - 1].arrivalDateTime)}` : undefined;
          const backTimes = back ? `${timeOf(back.departureDateTime)} → ${timeOf(offer.flight.inbound[offer.flight.inbound.length - 1].arrivalDateTime)}` : undefined;
          return (
            <li key={offer.id} className={`flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line-soft px-5 py-4 last:border-b-0 ${current ? "bg-forest-soft/60" : ""}`}>
              <div className="min-w-0 flex-[1_1_260px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[17px] font-bold">
                    {formatDayShort(offer.departDate)} – {formatDayShort(offer.returnDate)}
                  </span>
                  <span className="text-sm text-muted">{nightsLabel(offer.nights)}</span>
                  {current && <span className="rounded-full bg-forest px-2 py-0.5 text-xs font-bold text-white">zobrazený termín</span>}
                  {offer.priceCzk === cheapest && <span className="rounded-full bg-sun-bg px-2 py-0.5 text-xs font-bold text-sun-fg">nejlevnější</span>}
                </div>
                <div className="mt-1 text-sm text-body">
                  z {originGenitive(offer.origin)} ({offer.origin}) · {offer.flight.airline}
                  {outTimes ? ` · tam ${outTimes}` : ""}
                  {backTimes ? ` · zpět ${backTimes}` : ""}
                </div>
              </div>
              <div className="flex-[0_0_150px]">
                <div className="font-display text-[24px] font-bold leading-tight">{formatCzk(offer.priceCzk)}</div>
                <div className="text-xs text-muted">
                  {kind === "verified" ? "ověřená" : kind === "current" ? "aktuální" : "orientační"} · {formatRelative(offer.lastCheckedAt, now)}
                </div>
              </div>
              <div className="flex flex-none flex-wrap items-center gap-2">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${linkLabel(link.tier, link.airlineName)}: ${formatDayShort(offer.departDate)} – ${formatDayShort(offer.returnDate)}`}
                  className="tw-btn inline-flex items-center gap-1.5 rounded-xl bg-forest px-3.5 py-2.5 text-sm font-semibold text-white no-underline hover:text-white"
                >
                  {linkLabel(link.tier, link.airlineName)}
                  <ExternalIcon size={13} />
                </a>
                {!current && (
                  <Link href={`/vylet/${encodeURIComponent(offer.id)}`} className="rounded-xl border border-line-strong px-3 py-2 text-sm font-semibold text-ink no-underline">
                    Detail
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {dates.length > VISIBLE && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-3 border-0 bg-transparent p-0 text-[15px] font-semibold text-forest">
          {showAll ? "Zobrazit méně" : `Zobrazit všechny termíny (${dates.length})`}
        </button>
      )}
      <p className="m-0 mt-2 text-[13px] text-muted">Tlačítko otevře aerolinku s předvyplněnou trasou, termínem a počtem cestujících. Cenu a dostupnost ověř tam.</p>
    </section>
  );
}
