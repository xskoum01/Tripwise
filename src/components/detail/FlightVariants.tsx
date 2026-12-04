"use client";

import type { MouseEvent } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { VARIANT_ROLE_LABEL, type RankedVariant } from "@/lib/flights/variantPolicy";
import { czechAirlineNames, formatCzk } from "@/lib/format/czech";
import { tripHref } from "./DateSelector";

/**
 * "Varianty letu" — up to three meaningful flight combinations for the selected
 * dates and departure airport (Doporučená / Nejlevnější / Nejpohodlnější).
 * Switching only swaps already loaded catalogue offers: no API call.
 * Not rendered when there is nothing to choose.
 */
export function FlightVariants({ variants, selectedId, onSelect }: { variants: RankedVariant<CatalogueOffer>[]; selectedId: string; onSelect: (offer: CatalogueOffer) => void }) {
  if (variants.length < 2) return null;

  function choose(event: MouseEvent<HTMLAnchorElement>, offer: CatalogueOffer) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onSelect(offer);
  }

  return (
    <section aria-labelledby="variants-h">
      <h2 id="variants-h" className="m-0 mb-3.5 font-display text-[22px] font-bold tracking-[-0.01em]">
        Varianty letu
      </h2>
      <ul className="-mx-4 my-0 flex list-none snap-x gap-3 overflow-x-auto px-4 pb-1.5 pt-0.5 sm:mx-0 sm:px-0.5">
        {variants.map(({ item, role, note }) => {
          const selected = item.id === selectedId;
          return (
            <li key={item.id} className="flex-none snap-start">
              <a
                href={tripHref(item.id)}
                onClick={(event) => choose(event, item)}
                aria-current={selected ? "true" : undefined}
                className={`flex w-[236px] flex-col gap-1 rounded-[18px] border px-5 py-3.5 no-underline transition-colors ${
                  selected ? "border-forest bg-forest text-white hover:text-white" : "border-line bg-white text-ink hover:border-line-strong hover:text-ink"
                }`}
              >
                <span className={`text-xs font-bold uppercase tracking-[0.08em] ${selected ? "text-white/85" : "text-forest"}`}>{VARIANT_ROLE_LABEL[role]}</span>
                <span className="font-display text-[22px] font-bold leading-tight">{formatCzk(item.priceCzk)}</span>
                <span className="truncate text-sm font-semibold">{czechAirlineNames(item.flight.airline)}</span>
                <span className={`text-[13px] leading-snug ${selected ? "text-white/85" : "text-muted"}`}>{note}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
