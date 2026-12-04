"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { placeName } from "@/lib/eurotrip/itinerary";
import { legBooking } from "@/lib/eurotrip/legLinks";
import { legSourceLabel } from "@/lib/eurotrip/presentation";
import type { EurotripLeg } from "@/lib/eurotrip/types";
import { formatCzk, formatDayShort, formatDuration, formatRelative, pluralCz, timeOf } from "@/lib/format/czech";
import { ExternalIcon, RefreshIcon } from "@/components/ui/icons";

type RefreshState =
  | { kind: "idle" | "loading" }
  | { kind: "done"; status: "confirmed" | "not-confirmed" | "resolved"; previous: number; current: number; alternatives: number }
  | { kind: "error"; message: string };

/** Never presents another flight as the new price of a known one (see legRefresh.ts). */
function refreshMessage(state: Extract<RefreshState, { kind: "done" }>): string {
  if (state.status === "not-confirmed") return `Tento let se teď nepodařilo znovu najít — necháváme poslední známou cenu ${formatCzk(state.previous)}.`;
  if (state.status === "resolved") return `Našli jsme konkrétní let za ${formatCzk(state.current)} (dřív orientačně ${formatCzk(state.previous)}).`;
  if (state.current === state.previous) return "Cena se nezměnila.";
  return `Cena ${state.current < state.previous ? "klesla" : "stoupla"} z ${formatCzk(state.previous)} na ${formatCzk(state.current)}.`;
}

function RefreshLegButton({ itineraryId, legIndex }: { itineraryId: string; legIndex: number }) {
  const router = useRouter();
  const [state, setState] = useState<RefreshState>({ kind: "idle" });
  const busy = useRef(false);

  async function refresh() {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/eurotrip/refresh-leg", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itineraryId, legIndex }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ kind: "error", message: body.code === "bad_request" && body.error ? body.error : "Aktuální cenu se teď nepodařilo zjistit." });
        return;
      }
      setState({ kind: "done", status: body.status, previous: body.previousPriceCzk, current: body.currentPriceCzk, alternatives: body.alternatives ?? 0 });
      router.refresh();
    } catch {
      setState({ kind: "error", message: "Server neodpověděl." });
    } finally {
      busy.current = false;
    }
  }

  const loading = state.kind === "loading";
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={refresh}
        disabled={loading}
        aria-busy={loading}
        className="tw-btn inline-flex min-h-11 items-center gap-2 rounded-[12px] border border-line-strong bg-white px-3.5 py-2 text-[15px] font-semibold text-ink disabled:cursor-wait disabled:opacity-70"
      >
        <RefreshIcon size={15} className={loading ? "animate-spin" : undefined} />
        {loading ? "Zjišťujeme cenu…" : "Aktualizovat cenu"}
      </button>
      <p aria-live="polite" className="m-0 text-[13px] leading-snug text-muted">
        {state.kind === "done" && refreshMessage(state)}
        {state.kind === "error" && <span className="text-danger-fg">{state.message} Zobrazujeme poslední známou cenu.</span>}
      </p>
    </div>
  );
}

export function LegCard({ leg, index, total, itineraryId, adults, now, canRefresh }: { leg: EurotripLeg; index: number; total: number; itineraryId: string; adults: number; now: Date; canRefresh: boolean }) {
  const booking = legBooking(leg, adults);
  const segments = leg.segments ?? [];
  const first = segments[0];
  const last = segments[segments.length - 1];
  const stops = leg.stops === undefined ? undefined : leg.stops === 0 ? "přímý let" : `${leg.stops} ${pluralCz(leg.stops, "přestup", "přestupy", "přestupů")}`;
  const numbers = segments.map((s) => s.flightNumber).filter(Boolean).join(" + ");
  const label = index === total - 1 ? "Let domů" : `${index + 1}. let`;

  return (
    <li className="border-b border-line-soft px-5 py-5 last:border-b-0 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <span className="text-xs font-bold uppercase tracking-[0.08em] text-forest">{label}</span>
          <span className="font-semibold">{formatDayShort(leg.date)}</span>
        </div>
        <span className="font-display text-[22px] font-bold leading-none">{formatCzk(leg.priceCzk)}</span>
      </div>
      <p className="m-0 mt-2 text-[17px] font-semibold">
        {placeName(leg.from)} ({leg.from}) → {placeName(leg.to)} ({leg.to})
      </p>
      <p className="m-0 mt-1 text-sm text-muted">
        {[
          first && last ? `${timeOf(first.departureDateTime)} → ${timeOf(last.arrivalDateTime)}${leg.arrivalDate && leg.arrivalDate > leg.date ? " (+1 den)" : ""}` : undefined,
          leg.airline,
          numbers || undefined,
          stops,
          formatDuration(leg.durationMin),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="m-0 mt-1 text-[13px] text-muted">
        Na osobu · {legSourceLabel(leg)}, zjištěno {formatRelative(leg.observedAt, now)}
        {leg.completeness === "price-only" ? " · konkrétní let a čas zatím neznáme" : ""}
      </p>
      <div className="mt-3.5 flex flex-wrap items-start gap-x-3 gap-y-2.5">
        <a
          href={booking.primary.url}
          target="_blank"
          rel="noopener noreferrer"
          className="tw-btn inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-[12px] bg-forest px-3.5 py-2 text-[15px] font-semibold text-white no-underline hover:text-white"
        >
          {booking.primary.label}
          <ExternalIcon size={14} />
        </a>
        {booking.primary.kind !== "google-flights" && (
          <a href={booking.google} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-forest no-underline hover:underline">
            Google Flights
            <ExternalIcon size={14} />
          </a>
        )}
        {canRefresh && <RefreshLegButton itineraryId={itineraryId} legIndex={index} />}
      </div>
      <p className="m-0 mt-2 text-[13px] text-muted">{booking.primary.note} · samostatná letenka</p>
    </li>
  );
}
