"use client";

import Link from "next/link";
import { useState } from "react";
import { ROUTES } from "@/lib/routes";
import type { TravelSearchRequest } from "@/lib/search/types";
import { draftFromSearchRequest } from "@/lib/watch/drafts";
import type { WatchRuleDraft } from "@/lib/watch/model";
import { useWatch } from "@/lib/watch/store";
import { RuleEditor } from "./RuleEditor";
import { WatchSheet } from "./WatchSheet";

/**
 * "Hlídat toto hledání" in the intelligent search: a rule prefilled from the
 * effective request the engine used (parsed wish + filters + removed chips),
 * so nothing has to be typed again. Editable before saving.
 */
export function WatchSearchButton({ request, totalMaxCzk, className }: { request: TravelSearchRequest; totalMaxCzk?: number; className?: string }) {
  const watch = useWatch();
  const [draft, setDraft] = useState<WatchRuleDraft | null>(null);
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
      <button type="button" onClick={() => setDraft(draftFromSearchRequest(request, { totalMaxCzk }))} className={className ?? "rounded-xl border-[1.5px] border-ink bg-white px-[18px] py-[12px] font-semibold text-ink"}>
        Hlídat toto hledání
      </button>
      <WatchSheet open={draft !== null} title="Hlídat toto hledání" onClose={() => setDraft(null)}>
        {draft && (
          <RuleEditor
            mode="create"
            initial={draft}
            onCancel={() => setDraft(null)}
            onSave={(next) => {
              watch.add(next);
              setDraft(null);
              setSaved(true);
            }}
          />
        )}
      </WatchSheet>
    </>
  );
}
