"use client";

import { useEffect, useRef, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import { INDEPENDENT_TICKETS_NOTICE } from "@/lib/eurotrip/presentation";
import type { EurotripCard as Card, EurotripDiagnostics, EurotripSearchStatus } from "@/lib/eurotrip/types";
import { usePreferences } from "@/lib/preferences/preferences";
import { InfoIcon, RouteIcon } from "@/components/ui/icons";
import { EurotripCard } from "./EurotripCard";
import { EurotripForm, type EurotripFormState, type Option } from "./EurotripForm";

type SearchResponse = { status: EurotripSearchStatus; message?: string; cards: Card[]; searchedAt: string; photos?: PhotoMap; diagnostics?: EurotripDiagnostics };

type ViewState = { kind: "idle" } | { kind: "loading" } | { kind: "done"; result: SearchResponse } | { kind: "error"; message: string };

const PROGRESS = ["Hledáme nejlevnější první lety…", "Zkoušíme, kam se dá letět dál…", "Hlídáme, abys v každém městě pár nocí zůstal…", "Hledáme let domů ve správný den…", "Skládáme nejlepší trasy…"];

/**
 * The /eurotrip planner. Opening the page or changing the form never calls a
 * provider — only the CTA does (one request at a time; a double click is ignored).
 */
export function EurotripPlanner({
  liveAvailable,
  unavailableMessage,
  months,
  destinationOptions,
  minDate,
  maxDate,
}: {
  liveAvailable: boolean;
  unavailableMessage?: string;
  months: Option[];
  destinationOptions: Option[];
  minDate: string;
  maxDate: string;
}) {
  const { preferences } = usePreferences();
  const [form, setForm] = useState<EurotripFormState>({
    origins: null,
    dateMode: "month",
    month: months[Math.min(2, months.length - 1)]?.value ?? "",
    dateFrom: "",
    dateTo: "",
    nightsMin: 7,
    nightsMax: 10,
    destinations: 2,
    flightBudget: "",
    returnTo: "same",
    requiredDestination: "",
    minNightsPerStop: 2,
    preferDirect: null,
  });
  const [view, setView] = useState<ViewState>({ kind: "idle" });
  const [step, setStep] = useState(0);
  const busy = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (view.kind !== "loading") return;
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, PROGRESS.length - 1)), 4000);
    return () => clearInterval(timer);
  }, [view.kind]);

  const origins = form.origins ?? preferences.defaultOrigins;

  async function submit() {
    if (busy.current || !liveAvailable) return;
    if (origins.length === 0) {
      setView({ kind: "error", message: "Vyber aspoň jedno letiště odletu." });
      return;
    }
    busy.current = true;
    setStep(0);
    setView({ kind: "loading" });
    try {
      const res = await fetch("/api/eurotrip/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, origins, preferDirect: form.preferDirect ?? preferences.preferDirect, flightBudget: form.flightBudget ? Number(form.flightBudget) : undefined, requiredDestination: form.requiredDestination || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setView({ kind: "error", message: typeof body.error === "string" ? body.error : "Hledání se nepovedlo. Zkus to prosím znovu." });
      else setView({ kind: "done", result: body as SearchResponse });
    } catch {
      setView({ kind: "error", message: "Server neodpověděl. Zkus to prosím znovu." });
    } finally {
      busy.current = false;
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  const loading = view.kind === "loading";
  const now = view.kind === "done" ? new Date(view.result.searchedAt) : new Date();

  return (
    <>
      <section aria-labelledby="planner-h" className="rounded-[28px] border border-line bg-white p-5 shadow-panel sm:p-7">
        <h2 id="planner-h" className="sr-only">
          Zadání cesty
        </h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <EurotripForm state={form} onChange={setForm} defaultOrigins={preferences.defaultOrigins} defaultPreferDirect={preferences.preferDirect} months={months} destinationOptions={destinationOptions} minDate={minDate} maxDate={maxDate} />
          {!liveAvailable && unavailableMessage && (
            <p role="status" className="m-0 mt-5 flex items-start gap-2.5 rounded-[14px] bg-sun-bg px-4 py-3 text-[15px] font-medium text-sun-fg">
              <InfoIcon size={18} className="mt-0.5 flex-none" />
              {unavailableMessage}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="submit"
              disabled={loading || !liveAvailable}
              aria-busy={loading}
              className="tw-btn inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] border-0 bg-forest px-6 py-4 text-base font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <RouteIcon size={18} />
              {loading ? "Hledáme trasu…" : "Navrhni mi evropské dobrodružství"}
            </button>
            <span className="text-[13px] text-muted">Hledání trvá obvykle 20–60 sekund. Ceny jsou orientační.</span>
          </div>
        </form>
      </section>

      <div ref={resultsRef} className="scroll-mt-4">
        {loading && (
          <div role="status" aria-live="polite" className="mt-8 flex items-center gap-3 rounded-[18px] bg-forest-soft px-5 py-4 text-[15px] font-semibold text-forest-dark">
            <span aria-hidden className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-forest border-t-transparent" />
            {PROGRESS[step]}
          </div>
        )}
        {view.kind === "error" && (
          <p role="alert" className="m-0 mt-8 rounded-[18px] bg-danger-bg px-5 py-4 text-[15px] font-medium text-danger-fg">
            {view.message}
          </p>
        )}
        {view.kind === "done" && <Results result={view.result} now={now} />}
      </div>
    </>
  );
}

function Results({ result, now }: { result: SearchResponse; now: Date }) {
  return (
    <section aria-labelledby="results-h" className="mt-10">
      <h2 id="results-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
        {result.cards.length > 0 ? "Navržené trasy" : "Trasu se nepodařilo složit"}
      </h2>
      {result.message && <p className={`m-0 mt-3 rounded-[14px] px-4 py-3 text-[15px] ${result.cards.length > 0 ? "bg-sun-bg text-sun-fg" : "bg-paper text-body"}`}>{result.message}</p>}
      {result.cards.length > 0 && (
        <>
          <div className="mt-5 grid gap-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(320px, 100%), 1fr))" }}>
            {result.cards.map((card, i) => (
              <EurotripCard key={card.itinerary.id} card={card} photos={result.photos ?? {}} now={now} priority={i === 0} />
            ))}
          </div>
          <p className="m-0 mt-6 flex items-start gap-2.5 rounded-[14px] bg-paper px-4 py-3 text-sm text-body">
            <InfoIcon size={18} className="mt-0.5 flex-none text-muted" />
            {INDEPENDENT_TICKETS_NOTICE}
          </p>
        </>
      )}
      {result.diagnostics && (
        <details className="mt-6 rounded-[14px] border border-dashed border-line-dashed bg-paper px-4 py-3 text-[13px] text-muted">
          <summary className="font-semibold">
            Diagnostika (jen admin): {result.diagnostics.creditsUsed}/{result.diagnostics.creditCap} kreditů · {result.diagnostics.providerCalls} dotazů · cache {result.diagnostics.cacheHits}
            {result.diagnostics.stoppedReason ? ` · stop: ${result.diagnostics.stoppedReason}` : ""}
          </summary>
          <ul className="m-0 mt-2 pl-5">
            {result.diagnostics.log.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
