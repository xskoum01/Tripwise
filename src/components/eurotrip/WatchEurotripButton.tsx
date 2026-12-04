"use client";

import Link from "next/link";
import { eurotripWatchDraft } from "@/lib/eurotrip/watchDraft";
import type { EurotripItinerary } from "@/lib/eurotrip/types";
import { ROUTES } from "@/lib/routes";
import { useWatch } from "@/lib/watch/store";
import { BellIcon } from "@/components/ui/icons";

const CLASS = "tw-btn inline-flex min-h-11 items-center gap-2 rounded-full border-0 bg-white px-4 py-3 text-[15px] font-semibold text-ink";

/** "Hlídat tento výlet" — creates a watchlist rule of kind "eurotrip" for this exact itinerary. */
export function WatchEurotripButton({ itinerary, adults }: { itinerary: EurotripItinerary; adults: number }) {
  const { state, add } = useWatch();
  const watching = state.rules.some((rule) => rule.kind === "eurotrip" && rule.eurotrip.eurotripId === itinerary.id && rule.status !== "ended");

  if (watching) {
    return (
      <Link href={ROUTES.watchlist} aria-label="Výlet hlídáme — otevřít Hlídání" className={CLASS}>
        <BellIcon />
        <span className="hidden min-[400px]:inline">Hlídáme</span>
      </Link>
    );
  }
  return (
    <button type="button" onClick={() => add(eurotripWatchDraft(itinerary, adults))} aria-label="Hlídat tento výlet" className={CLASS}>
      <BellIcon />
      <span className="hidden min-[400px]:inline sm:hidden">Hlídat</span>
      <span className="hidden sm:inline">Hlídat tento výlet</span>
    </button>
  );
}
