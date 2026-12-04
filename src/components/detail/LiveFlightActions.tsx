"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk } from "@/lib/format/czech";
import { ExternalIcon, RefreshIcon } from "@/components/ui/icons";
import { tripPath } from "@/lib/routes";

type BookingChoice = { bookWith: string; isAirline: boolean; price?: number; url: string; method: "POST" | "GET"; fields: Array<[string, string]>; separateTickets: boolean };

type RefreshState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; status: "confirmed" | "not-confirmed" | "resolved"; previous: number; current: number; complete: boolean; alternatives: number }
  | { kind: "error"; message: string };

/**
 * Never presents a different itinerary as the new price of the original one:
 * a price change is reported only for the same flights ("confirmed").
 */
function refreshMessage(state: Extract<RefreshState, { kind: "done" }>): string {
  const others = state.alternatives > 0 ? " Další nalezené lety najdeš ve Variantách letu." : "";
  if (state.status === "not-confirmed") return `Tyto lety se teď nepodařilo znovu ověřit — necháváme poslední známou cenu ${formatCzk(state.previous)}.${others}`;
  if (state.status === "resolved") return `Našli jsme konkrétní lety pro tento termín za ${formatCzk(state.current)}.${state.complete ? "" : " Zpáteční let se nepodařilo upřesnit."}${others}`;
  const change = state.current === state.previous ? "Cena se nezměnila." : `Cena ${state.current < state.previous ? "klesla" : "stoupla"} z ${formatCzk(state.previous)} na ${formatCzk(state.current)}.`;
  return `${change}${others}`;
}

/**
 * "Aktualizovat cenu" — asks Google Flights (via SerpApi, server-side) for
 * exactly this route and dates. One click = at most 2 paid searches; repeated
 * clicks within an hour are served from cache. Credit usage stays in the API
 * response and the SerpApi diagnostics in /admin — never in this UI.
 * A failed refresh keeps the last known price on the page.
 */
export function RefreshPriceButton({ offer }: { offer: CatalogueOffer }) {
  const router = useRouter();
  const [state, setState] = useState<RefreshState>({ kind: "idle" });
  // A ref, not state: two clicks in the same frame must not send two requests.
  const busy = useRef(false);

  async function refresh() {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/flights/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: offer.id }) });
      const body = await res.json();
      if (!res.ok) {
        // Provider/budget details belong to diagnostics, not to the customer.
        console.warn("[refresh]", body.code, body.error);
        setState({ kind: "error", message: body.code === "bad_request" && body.error ? body.error : "Aktuální cenu se teď nepodařilo zjistit." });
        return;
      }
      setState({ kind: "done", status: body.status, previous: body.previousPriceCzk, current: body.offer.priceCzk, complete: body.complete, alternatives: body.alternatives ?? 0 });
      if (body.refreshedId && body.refreshedId !== offer.id) router.push(tripPath(body.refreshedId));
      else router.refresh();
    } catch {
      setState({ kind: "error", message: "Server neodpověděl." });
    } finally {
      busy.current = false;
    }
  }

  const loading = state.kind === "loading";
  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <button
        type="button"
        onClick={refresh}
        disabled={loading}
        aria-busy={loading}
        className="tw-btn inline-flex items-center gap-2 rounded-[14px] border border-line-strong bg-white px-4 py-3 text-[15px] font-semibold text-ink disabled:cursor-wait disabled:opacity-70"
      >
        <RefreshIcon size={16} className={loading ? "animate-spin" : undefined} />
        {loading ? "Zjišťujeme cenu…" : "Aktualizovat cenu"}
      </button>
      <p aria-live="polite" className="m-0 max-w-xs text-[13px] leading-snug text-muted sm:text-right">
        {state.kind === "done" && refreshMessage(state)}
        {state.kind === "error" && <span className="text-danger-fg">{state.message} Zobrazujeme poslední známou cenu.</span>}
      </p>
    </div>
  );
}

/** Booking options from Google Flights — opened via Google's own redirect (form POST), as Google Flights does. */
export function BookingOptions({ offer }: { offer: CatalogueOffer }) {
  const [state, setState] = useState<{ kind: "idle" | "loading" } | { kind: "done"; choices: BookingChoice[] } | { kind: "error"; message: string }>({ kind: "idle" });

  const busy = useRef(false);

  async function load() {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/flights/booking", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: offer.id }) });
      const body = await res.json();
      if (!res.ok) setState({ kind: "error", message: body.error ?? "Rezervační možnosti se nepodařilo načíst." });
      else setState({ kind: "done", choices: body.choices });
    } catch {
      setState({ kind: "error", message: "Server neodpověděl." });
    } finally {
      busy.current = false;
    }
  }

  if (state.kind !== "done") {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <button type="button" onClick={load} disabled={state.kind === "loading"} className="tw-btn rounded-[14px] border border-line-strong bg-white px-4 py-3 text-[15px] font-semibold text-ink disabled:opacity-60">
          {state.kind === "loading" ? "Načítáme rezervační možnosti…" : "Zobrazit rezervační možnosti"}
        </button>
        {state.kind === "error" && <p className="m-0 text-[13px] text-danger-fg">{state.message}</p>}
      </div>
    );
  }

  if (state.choices.length === 0) {
    return <p className="m-0 text-sm text-muted">Pro tuto kombinaci letů Google Flights žádné rezervační možnosti nevrátil — použij odkaz na aerolinku nebo Google Flights.</p>;
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <p className="m-0 text-sm font-semibold text-body">Kde koupit (ceny z Google Flights v okamžiku dotazu, bez záruky):</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {state.choices.map((choice) => (
          <li key={`${choice.bookWith}-${choice.price}`}>
            <form action={choice.url} method={choice.method} target="_blank" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-2.5">
              {choice.fields.map(([name, value], index) => (
                <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
              ))}
              <span className="text-[15px]">
                <b>{choice.bookWith}</b> {choice.isAirline && <span className="ml-1 rounded-full bg-forest-soft px-2 py-0.5 text-xs font-bold text-forest-dark">aerolinka</span>}
                {choice.separateTickets && <span className="ml-1 text-xs text-muted">samostatné letenky</span>}
              </span>
              <span className="flex items-center gap-3">
                {choice.price !== undefined && <b>{formatCzk(choice.price)}</b>}
                <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-3 py-2 text-sm font-semibold text-white">
                  Pokračovat
                  <ExternalIcon size={13} />
                </button>
              </span>
            </form>
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-muted">Odkazy vedou přes přesměrování Google Flights.</p>
    </div>
  );
}
