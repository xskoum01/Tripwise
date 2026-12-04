"use client";

import Link from "next/link";
import { useState } from "react";
import { placeName, stopsTitle } from "@/lib/eurotrip/itinerary";
import { eurotripHref } from "@/lib/eurotrip/presentation";
import { useSavedEurotrips } from "@/lib/eurotrip/savedEurotrips";
import { formatCzk, formatShortRange, nightsLabel } from "@/lib/format/czech";
import { ROUTES } from "@/lib/routes";
import { CloseIcon } from "@/components/ui/icons";

/** "Uložené Eurotripy" on /favorites — a compact list of saved snapshots (renders nothing when empty). */
export function SavedEurotrips() {
  const { items, remove } = useSavedEurotrips();
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="saved-eurotrips-h" className="mt-14">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="saved-eurotrips-h" className="m-0 font-display text-[32px] font-bold tracking-[-0.02em]">
          Uložené Eurotripy
        </h2>
        <Link href={ROUTES.eurotrip} className="text-[15px] font-semibold text-forest no-underline hover:underline">
          Naplánovat další
        </Link>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))" }}>
        {items.map(({ id, snapshot, flightTotalAtSave }) => {
          const past = snapshot.startDate < today;
          return (
            <li key={id} className="relative flex min-w-0 flex-col gap-1 rounded-[18px] border border-line bg-white p-5 pr-14">
              <Link href={eurotripHref(snapshot)} className="font-display text-xl font-bold text-ink no-underline hover:underline">
                {stopsTitle(snapshot)}
              </Link>
              <span className="text-sm text-muted">
                {placeName(snapshot.origin)} → {snapshot.stays.map((s) => s.city).join(" → ")} → {placeName(snapshot.returnAirport)}
              </span>
              <span className="text-sm text-body">
                {formatShortRange(snapshot.startDate, snapshot.endDate)} · {nightsLabel(snapshot.metrics.totalNights)} · letenky {formatCzk(flightTotalAtSave)} / os. při uložení
              </span>
              {past && <span className="text-[13px] font-semibold text-sun-fg">Termín už proběhl</span>}
              <button type="button" onClick={() => remove(id)} aria-label={`Odebrat ${stopsTitle(snapshot)}`} className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full border-0 bg-transparent text-muted hover:bg-sand hover:text-ink">
                <CloseIcon size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
