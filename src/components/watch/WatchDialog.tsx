"use client";

import type { WatchRule, WatchRuleDraft } from "@/lib/watch/model";
import { ExactWatchForm } from "./ExactWatchForm";
import { OpportunityForm } from "./OpportunityForm";
import { WatchSheet } from "./WatchSheet";

/**
 * The create / edit dialog of every watch. Exact flights and Eurotrips get
 * the compact alert form (their trip is fixed); everything else the one
 * travel-opportunity form — no choice of rule type first.
 */
export type WatchDialogState = { mode: "create"; draft: WatchRuleDraft } | { mode: "edit"; rule: WatchRule } | null;

export function WatchDialog({ state, onSave, onClose }: { state: WatchDialogState; onSave: (draft: WatchRuleDraft, mode: "create" | "edit") => void; onClose: () => void }) {
  const draft: WatchRuleDraft | undefined = state ? (state.mode === "edit" ? (state.rule as WatchRuleDraft) : state.draft) : undefined;
  const fixedTrip = draft?.kind === "exact-flight" || draft?.kind === "eurotrip";
  const title = state?.mode === "edit" ? "Upravit hlídač" : fixedTrip ? (draft?.kind === "eurotrip" ? "Hlídat Eurotrip" : "Hlídat tento let") : "Nový hlídač";
  const description = fixedTrip ? "Upozorníme na zlevnění, cílovou cenu, levnější termín nebo lepší spojení." : "Jakou cestovní příležitost hledáš?";
  const key = state ? (state.mode === "edit" ? state.rule.id : `${state.draft.kind}-${state.draft.title}`) : "none";

  return (
    <WatchSheet open={state !== null} title={title} description={description} wide={!fixedTrip} onClose={onClose}>
      {state && draft &&
        (fixedTrip ? (
          <ExactWatchForm key={key} initial={draft} mode={state.mode} onCancel={onClose} onSave={(next) => onSave(next, state.mode)} />
        ) : (
          <OpportunityForm key={key} initial={draft} mode={state.mode} onCancel={onClose} onSave={(next) => onSave(next, state.mode)} />
        ))}
    </WatchSheet>
  );
}
