"use client";

import Link from "next/link";
import { useState } from "react";
import { ROUTES } from "@/lib/routes";
import type { TravelSearchRequest } from "@/lib/search/types";
import { draftFromSearchRequest } from "@/lib/watch/drafts";
import { useWatch } from "@/lib/watch/store";
import { WatchDialog, type WatchDialogState } from "./WatchDialog";

/**
 * "Hlídat toto hledání" in the intelligent search: the one travel-opportunity
 * form prefilled from the effective request the engine used (parsed wish +
 * manual filters / overrides + removed chips) — never a re-parse of the
 * text. Editable before saving; opening it fetches nothing.
 */
export function WatchSearchButton({ request, totalMaxCzk, className }: { request: TravelSearchRequest; totalMaxCzk?: number; className?: string }) {
  const watch = useWatch();
  const [dialog, setDialog] = useState<WatchDialogState>(null);
  const [saved, setSaved] = useState(false);

  if (saved) {
    return (
      <Link href={ROUTES.watchlist} className={className ?? "rounded-xl bg-forest px-[18px] py-[13px] font-semibold text-white no-underline hover:text-white"}>
        Hlídáme · otevřít Hlídač
      </Link>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setDialog({ mode: "create", draft: draftFromSearchRequest(request, { totalMaxCzk }) })} className={className ?? "rounded-xl border-[1.5px] border-ink bg-white px-[18px] py-[12px] font-semibold text-ink"}>
        Hlídat toto hledání
      </button>
      <WatchDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onSave={(next) => {
          watch.add(next);
          setDialog(null);
          setSaved(true);
        }}
      />
    </>
  );
}
