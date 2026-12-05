"use client";

import { useEffect, useState } from "react";
import type { TravelpayoutsSupplementStatus } from "@/lib/discovery/supplements/travelpayoutsService";
import type { SupplementRunSummary } from "@/lib/discovery/supplements/types";
import { formatRelative, pluralCz } from "@/lib/format/czech";
import { RefreshIcon } from "@/components/ui/icons";

type RunState = { kind: "idle" } | { kind: "running" } | { kind: "done"; summary: SupplementRunSummary } | { kind: "error"; message: string };

function summaryText(s: SupplementRunSummary): string {
  const parts = [
    `${s.added} ${pluralCz(s.added, "nová nabídka", "nové nabídky", "nových nabídek")}`,
    `${s.updated} ${pluralCz(s.updated, "aktualizovaná", "aktualizované", "aktualizovaných")}`,
    `${s.newDestinations} ${pluralCz(s.newDestinations, "nová destinace", "nové destinace", "nových destinací")}`,
  ];
  const stale = s.stale > 0 ? ` · ${s.stale} starých cen vynecháno` : "";
  const errors = s.errors.length > 0 ? ` · ${s.errors.length} ${pluralCz(s.errors.length, "dotaz selhal", "dotazy selhaly", "dotazů selhalo")}` : "";
  return `${parts.join(", ")} (${s.requests} dotazů zdarma)${stale}${errors}.`;
}

/**
 * Manual Travelpayouts discovery supplement: free cached Aviasales prices for
 * all departure airports, merged as indicative offers. Off unless enabled.
 */
export function TravelpayoutsSupplementCard() {
  const [status, setStatus] = useState<TravelpayoutsSupplementStatus | null>(null);
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const [now] = useState(() => new Date());

  useEffect(() => {
    fetch("/api/discovery/supplement")
      .then((res) => res.json())
      .then((body: TravelpayoutsSupplementStatus) => setStatus(body))
      .catch(() => setStatus(null));
  }, []);

  async function start() {
    setRun({ kind: "running" });
    try {
      const res = await fetch("/api/discovery/supplement", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { summary?: SupplementRunSummary; error?: string };
      if (!res.ok || !body.summary) {
        setRun({ kind: "error", message: body.error ?? `Doplnění se nepovedlo (HTTP ${res.status}).` });
        return;
      }
      setRun({ kind: "done", summary: body.summary });
      setStatus((current) => (current ? { ...current, lastRun: body.summary } : current));
    } catch {
      setRun({ kind: "error", message: "Server neodpověděl. Zkus to prosím znovu." });
    }
  }

  if (!status) return <p className="m-0 text-muted">Načítáme…</p>;
  const running = run.kind === "running";
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[15px]">
        Poslední doplnění:{" "}
        <b>{status.lastRun ? `${formatRelative(status.lastRun.finishedAt, now)} — ${summaryText(status.lastRun)}` : "zatím neproběhlo"}</b>
      </p>
      <p className="m-0 text-sm text-muted">
        Všech 7 letišť × {status.months} {pluralCz(status.months, "měsíc", "měsíce", "měsíců")}, nejvýš {status.perOrigin} nabídek na letiště, jen ceny mladší než {status.maxAgeHours} h. Pauza mezi
        doplněními {Math.round(status.cooldownMinutes / 60)} h. Žádné kredity SerpApi.
      </p>
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          onClick={start}
          disabled={!status.available || running}
          title={status.available ? undefined : status.reason}
          className="tw-btn inline-flex items-center gap-2 rounded-xl border border-line-strong bg-white px-4 py-[10px] text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshIcon size={16} className={running ? "animate-spin" : undefined} />
          {running ? "Doplňujeme z Travelpayouts…" : "Doplnit z Travelpayouts"}
        </button>
        <p aria-live="polite" className="m-0 max-w-md text-[13px] leading-snug text-muted">
          {!status.available && run.kind === "idle" && status.reason}
          {running && "Postupně se ptáme na 7 letišť; trvá to asi půl minuty."}
          {run.kind === "done" && `Hotovo: ${summaryText(run.summary)}`}
          {run.kind === "error" && <span className="text-danger-fg">{run.message}</span>}
        </p>
      </div>
    </div>
  );
}
