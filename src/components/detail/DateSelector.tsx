"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatShortRange, originName } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";

/** Deep link of one trip date — also the card's href, so middle-click / copy link keep working. */
export function tripHref(id: string): string {
  return tripPath(id);
}

/**
 * "Vyber si termín" — compact horizontal selector of the known dates for this
 * destination. Cards show only the date range and departure airport; the rest
 * of the page updates for the selected date. Catalogue data only (no API call).
 */
export function DateSelector({ dates, selectedId, onSelect }: { dates: CatalogueOffer[]; selectedId: string; onSelect: (offer: CatalogueOffer) => void }) {
  const listRef = useRef<HTMLUListElement>(null);
  const selectedRef = useRef<HTMLAnchorElement>(null);

  // Keep the selected card visible when it sits further right in a long list
  // (horizontal scroll of the list only — never scroll the page).
  useEffect(() => {
    const list = listRef.current;
    const card = selectedRef.current?.parentElement;
    if (list && card && card.offsetLeft + card.offsetWidth > list.clientWidth) list.scrollLeft = card.offsetLeft - 16;
    // Only on mount — later selections are made by the user, so the card is already in view.
  }, []);

  if (dates.length < 2) return null;

  function choose(event: MouseEvent<HTMLAnchorElement>, offer: CatalogueOffer) {
    // Let modified clicks (new tab / window) use the deep link.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onSelect(offer);
  }

  return (
    <section aria-labelledby="dates-h">
      <h2 id="dates-h" className="m-0 mb-3.5 font-display text-[30px] font-bold tracking-[-0.02em]">
        Vyber si termín
      </h2>
      <ul ref={listRef} className="relative -mx-4 my-0 flex list-none snap-x gap-3 overflow-x-auto px-4 pb-1.5 pt-0.5 sm:mx-0 sm:px-0.5">
        {dates.map((offer) => {
          const selected = offer.id === selectedId;
          return (
            <li key={offer.id} className="flex-none snap-start">
              <a
                ref={selected ? selectedRef : undefined}
                href={tripHref(offer.id)}
                onClick={(event) => choose(event, offer)}
                aria-current={selected ? "true" : undefined}
                className={`flex min-w-[150px] flex-col justify-center gap-0.5 rounded-[18px] border px-5 py-3.5 no-underline transition-colors ${
                  selected ? "border-forest bg-forest text-white hover:text-white" : "border-line bg-white text-ink hover:border-line-strong hover:text-ink"
                }`}
              >
                <span className="whitespace-nowrap font-display text-[20px] font-bold leading-tight tracking-[-0.01em]">{formatShortRange(offer.departDate, offer.returnDate)}</span>
                <span className={`whitespace-nowrap text-sm ${selected ? "text-white/85" : "text-muted"}`}>
                  {originName(offer.origin)} ({offer.origin})
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
