"use client";

import type { MouseEvent } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatShortRange, originGenitive } from "@/lib/format/czech";
import type { TripAlternative } from "@/lib/intelligence/tripAlternatives";
import { tripHref } from "./DateSelector";

/**
 * "Stojí za zvážení" — up to three alternatives from offers already in the
 * catalogue (another date, a longer stay, better times, a direct flight or
 * another of the user's airports). Each line compares two real offers; the
 * selected trip stays selected until the user picks an alternative.
 */
export function AlternativesSection({ alternatives, onSelect }: { alternatives: TripAlternative[]; onSelect: (offer: CatalogueOffer) => void }) {
  if (alternatives.length === 0) return null;

  function choose(event: MouseEvent<HTMLAnchorElement>, offer: CatalogueOffer) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onSelect(offer);
  }

  return (
    <section aria-labelledby="alternatives-h" className="flex flex-col gap-3">
      <div>
        <h2 id="alternatives-h" className="m-0 font-display text-[22px] font-bold tracking-[-0.01em]">
          Stojí za zvážení
        </h2>
        <p className="m-0 mt-1 text-sm text-muted">Porovnání s dalšími nabídkami, které už máme v katalogu. Ceny jsou za osobu.</p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {alternatives.map((alt) => (
          <li key={alt.offer.id}>
            <a
              href={tripHref(alt.offer.id)}
              onClick={(event) => choose(event, alt.offer)}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-[16px] border border-line bg-white px-4 py-3 text-ink no-underline hover:border-line-strong hover:text-ink"
            >
              <span className="min-w-0 flex-[1_1_260px]">
                <b className="text-[15px]">{alt.title}</b>
                <span className="block text-[13px] text-muted">
                  {formatShortRange(alt.offer.departDate, alt.offer.returnDate)} z {originGenitive(alt.offer.origin)} · {alt.detail}
                </span>
              </span>
              <b className="whitespace-nowrap text-[16px]">{formatCzk(alt.offer.priceCzk)}</b>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
