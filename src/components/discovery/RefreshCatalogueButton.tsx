"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ScanSummary } from "@/lib/discovery/types";
import { pluralCz } from "@/lib/format/czech";
import { RefreshIcon } from "@/components/ui/icons";

type State = { kind: "idle" } | { kind: "running" } | { kind: "done"; summary: ScanSummary } | { kind: "error"; message: string };

function summaryText(summary: ScanSummary): string {
  const parts = [
    `${summary.added} ${pluralCz(summary.added, "nová nabídka", "nové nabídky", "nových nabídek")}`,
    `${summary.updated} ${pluralCz(summary.updated, "znovu ověřená", "znovu ověřené", "znovu ověřených")}`,
  ];
  if (summary.expired > 0) parts.push(`${summary.expired} ${pluralCz(summary.expired, "vypršela", "vypršely", "vypršelo")}`);
  const failed = summary.profiles.filter((p) => p.status === "failed").length;
  const suffix = failed > 0 ? ` · ${failed} z ${summary.profiles.length} hledání selhalo` : "";
  return `Hotovo: ${parts.join(", ")}${suffix}.${summary.message ? ` ${summary.message}` : ""}`;
}

/**
 * Manual catalogue refresh (MVP). Runs the server-side discovery scan with
 * the existing search engine; can take up to a minute or two.
 */
export function RefreshCatalogueButton({ allowed, disabledReason, running, variant = "subtle" }: { allowed: boolean; disabledReason?: string; running?: boolean; variant?: "subtle" | "primary" }) {
  const router = useRouter();
  const [state, setState] = useState<State>(running ? { kind: "running" } : { kind: "idle" });

  async function refresh() {
    setState({ kind: "running" });
    try {
      const response = await fetch("/api/discovery/scan", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { summary?: ScanSummary; error?: string };
      if (!response.ok || !body.summary) {
        setState({ kind: "error", message: body.error ?? `Obnovení se nepovedlo (HTTP ${response.status}).` });
        return;
      }
      setState({ kind: "done", summary: body.summary });
      router.refresh();
    } catch {
      setState({ kind: "error", message: "Server neodpověděl. Zkus to prosím znovu." });
    }
  }

  const isRunning = state.kind === "running";
  const classes =
    variant === "primary"
      ? "bg-forest text-white px-[22px] py-[14px] rounded-[14px] text-[15px]"
      : "bg-white text-ink border border-line-strong px-4 py-[10px] rounded-xl text-sm";

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={refresh}
        disabled={!allowed || isRunning}
        title={!allowed ? disabledReason : undefined}
        className={`tw-btn inline-flex items-center gap-2 font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${classes}`}
      >
        <RefreshIcon size={16} className={isRunning ? "animate-spin" : undefined} />
        {isRunning ? "Objevujeme nové výlety…" : "Obnovit katalog"}
      </button>
      <p aria-live="polite" className="m-0 max-w-md text-[13px] leading-snug text-muted">
        {isRunning && "Prohledáváme několik termínů a letišť postupně, aby zdroje nebyly přetížené. Může to trvat 1–2 minuty."}
        {state.kind === "done" && summaryText(state.summary)}
        {state.kind === "error" && <span className="text-danger-fg">{state.message}</span>}
        {state.kind === "idle" && !allowed && disabledReason}
      </p>
    </div>
  );
}
