"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { usePreferences } from "@/lib/preferences/preferences";
import { ROUTES } from "@/lib/routes";
import { destinationDraft, exactFlightDraft, similarHolidayDraft } from "@/lib/watch/drafts";
import type { WatchRuleDraft } from "@/lib/watch/model";
import { useWatch } from "@/lib/watch/store";
import { BellIcon } from "@/components/ui/icons";
import { RuleEditor } from "./RuleEditor";
import { WatchSheet } from "./WatchSheet";

/**
 * Trip detail hero bell: a small menu with three ways to watch the trip —
 * this exact flight, the destination in other dates, or similar holidays.
 * Each opens a prefilled, editable rule before anything is saved.
 */
export function WatchMenu({ offer }: { offer: CatalogueOffer }) {
  const { preferences } = usePreferences();
  const watch = useWatch();
  const existing = watch.exactRuleFor(offer.id);
  const watching = existing?.status === "active";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<WatchRuleDraft | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(next: WatchRuleDraft) {
    setOpen(false);
    setSaved(null);
    setDraft(next);
  }

  const itemCls = "flex w-full flex-col items-start gap-0.5 rounded-xl border-0 bg-transparent px-3 py-2.5 text-left text-[15px] font-semibold text-ink hover:bg-paper focus-visible:bg-paper";

  return (
    // Not `relative`: the menu aligns with the whole hero action group (its positioned parent), so it stays inside the hero on phones.
    <div ref={root}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={watching ? "Cenu hlídáme — možnosti hlídání" : "Hlídat cenu — možnosti hlídání"}
        className={`tw-btn inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border-0 px-3 py-3 text-[15px] font-semibold min-[400px]:px-4 ${watching ? "bg-forest text-white" : "bg-white text-ink"}`}
      >
        <BellIcon />
        {/* Icon-only on very narrow phones so the three hero actions fit next to each other. */}
        <span className="hidden min-[400px]:inline">{watching ? "Cenu hlídáme" : "Hlídat cenu"}</span>
      </button>
      {open && (
        <div role="menu" aria-label="Možnosti hlídání" className="absolute right-0 top-14 z-10 w-[min(320px,calc(100vw-68px))] rounded-[18px] bg-white p-1.5 text-ink shadow-lift">
          {existing ? (
            <div className="border-b border-line-soft px-3 pb-2.5 pt-2 text-sm text-body">
              {existing.status === "active" ? "Tento let hlídáš." : "Hlídání tohoto letu je pozastavené."}{" "}
              <button
                type="button"
                role="menuitem"
                onClick={() => watch.setStatus(existing.id, existing.status === "active" ? "paused" : "active")}
                className="border-0 bg-transparent p-0 font-semibold text-forest underline underline-offset-2"
              >
                {existing.status === "active" ? "Pozastavit" : "Obnovit"}
              </button>
            </div>
          ) : (
            <button type="button" role="menuitem" onClick={() => choose(exactFlightDraft(offer, preferences))} className={itemCls}>
              Hlídat tento let
              <span className="text-[13px] font-normal text-muted">Zlevnění, levnější termín nebo lepší spojení</span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => choose(destinationDraft(offer, preferences))} className={itemCls}>
            Hlídat tuto destinaci i v jiných termínech
            <span className="text-[13px] font-normal text-muted">{offer.city} za podobnou cenu kdykoli</span>
          </button>
          <button type="button" role="menuitem" onClick={() => choose(similarHolidayDraft(offer, preferences))} className={itemCls}>
            Hlídat podobné dovolené
            <span className="text-[13px] font-normal text-muted">Stejný typ výletu ve stejném měsíci</span>
          </button>
          <Link href={ROUTES.watchlist} role="menuitem" className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-forest no-underline hover:bg-paper">
            Otevřít Hlídač letenek
          </Link>
        </div>
      )}
      {saved && (
        <span role="status" className="absolute right-0 top-14 whitespace-nowrap rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white">
          {saved}
        </span>
      )}
      <WatchSheet open={draft !== null} title="Nový hlídač" onClose={() => setDraft(null)}>
        {draft && (
          <RuleEditor
            key={`${draft.kind}-${draft.title}`}
            mode="create"
            initial={draft}
            onCancel={() => setDraft(null)}
            onSave={(next) => {
              watch.add(next);
              setDraft(null);
              setSaved("Hlídač uložen");
              setTimeout(() => setSaved(null), 2400);
            }}
          />
        )}
      </WatchSheet>
    </div>
  );
}
