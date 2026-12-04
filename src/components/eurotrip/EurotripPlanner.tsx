"use client";

import { useEffect, useRef, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import { eurotripFormInput, initialEurotripForm, type EurotripFormState } from "@/lib/eurotrip/formState";
import { coverageNote, INDEPENDENT_TICKETS_NOTICE } from "@/lib/eurotrip/presentation";
import { describeEurotripSearch, parseEurotripRequest } from "@/lib/eurotrip/request";
import type { EurotripCard as Card, EurotripCoverage, EurotripDiagnostics, EurotripSearchStatus } from "@/lib/eurotrip/types";
import { usePreferences } from "@/lib/preferences/preferences";
import { InfoIcon, RouteIcon } from "@/components/ui/icons";
import { EurotripCard } from "./EurotripCard";
import { EurotripForm, type Option } from "./EurotripForm";

type SearchResponse = { status: EurotripSearchStatus; message?: string; cards: Card[]; searchedAt: string; photos?: PhotoMap; coverage?: EurotripCoverage; diagnostics?: EurotripDiagnostics };

type ViewState = { kind: "idle" } | { kind: "loading" } | { kind: "done"; result: SearchResponse } | { kind: "error"; message: string };

const PROGRESS = ["Hledáme nejlevnější první lety…", "Zkoušíme, kam se dá letět dál…", "Hlídáme, abys v každém městě pár nocí zůstal…", "Hledáme let domů ve správný den…", "Skládáme nejlepší trasy…"];

/**
 * The /eurotrip planner. Opening the page or changing the form never calls a
 * provider — only the CTA does (one request at a time; a double click is
 * ignored). The form is validated with the same rules as the API before
 * anything is sent.
 */
export function EurotripPlanner({
  liveAvailable,
  unavailableMessage,
  months,
  rolling,
  bounds,
  maxDestinations,
  destinationNames,
}: {
  liveAvailable: boolean;
  unavailableMessage?: string;
  months: Option[];
  rolling: { from: string; to: string };
  bounds: { from: string; to: string };
  maxDestinations: number;
  destinationNames: string[];
}) {
  const { preferences } = usePreferences();
  const [form, setForm] = useState<EurotripFormState>(() => initialEurotripForm(months.map((m) => m.value), maxDestinations));
  const [attempted, setAttempted] = useState(false);
  const [view, setView] = useState<ViewState>({ kind: "idle" });
  const [step, setStep] = useState(0);
  const busy = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (view.kind !== "loading") return;
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, PROGRESS.length - 1)), 4000);
    return () => clearInterval(timer);
  }, [view.kind]);

  const input = eurotripFormInput(form, preferences.defaultOrigins);
  const validation = parseEurotripRequest(input, new Date(), { maxDestinations });
  const summary = describeEurotripSearch({ nightsMin: form.nightsMin, nightsMax: form.nightsMax, destinationsMin: form.destinationsMin, destinationsMax: form.destinationsMax, origins: input.origins });

  async function submit() {
    if (busy.current || !liveAvailable) return;
    setAttempted(true);
    if (!validation.ok) return;
    busy.current = true;
    setStep(0);
    setView({ kind: "loading" });
    try {
      const res = await fetch("/api/eurotrip/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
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
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <EurotripForm
            state={form}
            onChange={setForm}
            defaultOrigins={preferences.defaultOrigins}
            months={months}
            rolling={rolling}
            bounds={bounds}
            maxDestinations={maxDestinations}
            destinationNames={destinationNames}
          />
          {!liveAvailable && unavailableMessage && (
            <p role="status" className="m-0 mt-5 flex items-start gap-2.5 rounded-[14px] bg-sun-bg px-4 py-3 text-[15px] font-medium text-sun-fg">
              <InfoIcon size={18} className="mt-0.5 flex-none" />
              {unavailableMessage}
            </p>
          )}
          <p className="m-0 mt-6 text-[15px] font-semibold text-ink" aria-live="polite">
            {summary}
          </p>
          {!validation.ok && (
            <p role={attempted ? "alert" : undefined} className={`m-0 mt-3 rounded-[12px] px-4 py-2.5 text-[14px] font-medium ${attempted ? "bg-danger-bg text-danger-fg" : "bg-sun-bg text-sun-fg"}`}>
              {validation.error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="submit"
              disabled={loading || !liveAvailable}
              aria-busy={loading}
              className="tw-btn inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] border-0 bg-forest px-6 py-4 text-base font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <RouteIcon size={18} />
              {loading ? "Hledáme trasu…" : "Najdi mi Eurotrip"}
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
      {result.coverage && coverageNote(result.coverage) && <p className="m-0 mt-3 rounded-[14px] bg-paper px-4 py-3 text-[15px] text-body">{coverageNote(result.coverage)}</p>}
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
