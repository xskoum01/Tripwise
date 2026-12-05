"use client";

import { useMemo, useRef, useState } from "react";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { legBooking } from "@/lib/eurotrip/legLinks";
import type { EurotripLeg } from "@/lib/eurotrip/types";
import { formatCzk, formatDuration, originGenitive, originName } from "@/lib/format/czech";
import { compareOpenJaw, TRANSPORT_OPTIONS, type OpenJawOption, type OpenJawVerdict, type TransportPreference } from "@/lib/openJaw/economics";
import { nearbyReturnAirports } from "@/lib/openJaw/groundTransport";
import type { OpenJawLookup } from "@/lib/openJaw/service";
import { ChoiceButton } from "@/components/settings/controls";

/**
 * "Návrat na jiné letiště" — optional open-jaw comparison on the trip detail.
 * Same-airport return stays the default and nothing is fetched until the user
 * asks (≤ 2 paid searches). Changing the transport preference or the number of
 * travellers recomputes locally, without another request.
 */

const VERDICT: Record<OpenJawVerdict, { label: string; className: string }> = {
  recommended: { label: "Vyplatí se", className: "bg-forest-soft text-forest-dark" },
  "same-airport": { label: "Stejné letiště", className: "bg-canvas text-body" },
  uncertain: { label: "Nejisté", className: "bg-sun-bg text-sun-fg" },
  "not-worth": { label: "Nevyplatí se", className: "bg-canvas text-muted" },
};

type State = { kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "done"; lookup: OpenJawLookup };

export function OpenJawSection({ offer, adults }: { offer: CatalogueOffer; adults: number }) {
  const candidates = useMemo(() => nearbyReturnAirports(offer.origin).filter((code) => code !== offer.destinationCode).slice(0, 4), [offer.origin, offer.destinationCode]);
  // One alternative per comparison: the return request then asks for exactly two airports (home + this one),
  // the shape live-verified on 2026-12-05; five arrival airports in one request came back empty.
  const [airport, setAirport] = useState<string | undefined>(candidates[0]);
  const [preference, setPreference] = useState<TransportPreference>("public");
  const [state, setState] = useState<State>({ kind: "idle" });
  const busy = useRef(false);
  // A result belongs to one offer; another date or variant starts over.
  const lookup = state.kind === "done" && state.lookup.offerId === offer.id ? state.lookup : undefined;
  const comparison = useMemo(
    () =>
      lookup
        ? compareOpenJaw({ origin: lookup.origin, destination: lookup.destination, baselinePerPersonCzk: lookup.baselinePerPersonCzk, adults, preference, outbound: lookup.outbound, inbound: lookup.inbound })
        : undefined,
    [lookup, adults, preference],
  );

  if (candidates.length === 0) return null;

  async function compare() {
    if (busy.current || !airport) return;
    busy.current = true;
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/trips/open-jaw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: offer.id, returnAirports: [airport] }) });
      const body = await res.json();
      if (!res.ok) {
        console.warn("[open-jaw]", body.code, body.error);
        setState({ kind: "error", message: errorMessage(body) });
        return;
      }
      setState({ kind: "done", lookup: body as OpenJawLookup });
    } catch {
      setState({ kind: "error", message: "Server neodpověděl." });
    } finally {
      busy.current = false;
    }
  }

  const loading = state.kind === "loading";

  return (
    <section aria-labelledby="openjaw-h" className="rounded-[22px] border border-line bg-white px-5 py-6 sm:px-6">
      <h2 id="openjaw-h" className="m-0 font-display text-[24px] font-bold tracking-[-0.02em]">
        Návrat na jiné letiště
      </h2>
      <p className="m-0 mt-1.5 text-[15px] text-body">
        Standardně se vracíš do {originGenitive(offer.origin)}. Porovnáme, jestli se vyplatí přiletět zpátky jinam — i s cestou domů.
      </p>

      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 text-[13px] font-semibold text-muted">Kam se můžeš vrátit</legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {candidates.map((code) => (
            <ChoiceButton key={code} role="radio" pressed={airport === code} onClick={() => setAirport(code)}>
              {originName(code)} <span className="font-normal text-muted">({code})</span>
            </ChoiceButton>
          ))}
        </div>
      </fieldset>

      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 text-[13px] font-semibold text-muted">Jak se dostaneš domů</legend>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
          {TRANSPORT_OPTIONS.map(([id, label, hint]) => (
            <ChoiceButton key={id} role="radio" pressed={preference === id} onClick={() => setPreference(id)}>
              <span className="block">{label}</span>
              <span className="block text-[13px] font-normal text-muted">{hint}</span>
            </ChoiceButton>
          ))}
        </div>
      </fieldset>

      {!lookup && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={compare}
            disabled={loading || !airport}
            aria-busy={loading}
            className="tw-btn inline-flex items-center gap-2 rounded-[14px] border border-line-strong bg-white px-4 py-3 text-[15px] font-semibold text-ink disabled:cursor-wait disabled:opacity-70"
          >
            {loading ? "Porovnávám…" : "Porovnat návrat"}
          </button>
          <span className="text-[13px] text-muted">Hledá jednosměrné lety tam a zpět (nejvýš 2 dotazy na ceny).</span>
        </div>
      )}
      {state.kind === "error" && (
        <p role="alert" className="m-0 mt-3 text-[15px] font-semibold text-danger-fg">
          {state.message}
        </p>
      )}

      {comparison && (
        <div className="mt-6" aria-live="polite">
          <p className="m-0 text-[15px]">
            Zpáteční letenka z {originGenitive(offer.origin)}: <strong>{formatCzk(comparison.baselineTotalCzk)}</strong>
            {adults > 1 ? ` za ${adults} osoby` : ""}.{" "}
            {comparison.recommended
              ? `Vyplatí se návrat do ${originGenitive(comparison.recommended.returnAirport)}.`
              : "Návrat na jiné letiště se teď nevyplatí jistě — zůstaň u zpáteční letenky."}
          </p>
          <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
            {comparison.options.map((option) => (
              <OptionCard key={option.returnAirport} option={option} adults={adults} />
            ))}
          </ul>
          {comparison.notes.map((note) => (
            <p key={note} className="m-0 mt-3 text-[13px] text-muted">
              {note}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

/** Explains blocked budgets and limits (our own Czech messages); anything else stays generic. */
function errorMessage(body: { code?: string; error?: string; detail?: string }): string {
  if (!body.error) return "Porovnání se teď nepodařilo načíst.";
  if (body.code === "budget_blocked") return [body.error, body.detail].filter(Boolean).join(" ");
  if (body.code === "bad_request" || body.code === "quota_exhausted" || body.code === "rate_limited") return body.error;
  return "Porovnání se teď nepodařilo načíst.";
}

function LegLine({ label, leg, adults }: { label: string; leg: EurotripLeg; adults: number }) {
  const booking = legBooking(leg, adults);
  const time = leg.segments?.[0]?.departureDateTime.slice(11, 16);
  const stops = leg.stops === 0 ? "přímý" : leg.stops ? `${leg.stops} přestup${leg.stops > 1 ? "y" : ""}` : undefined;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[14px]">
      <span>
        <span className="font-semibold">{label}</span> {leg.from} → {leg.to}
        {time ? ` · ${time}` : ""}
        {leg.airline ? ` · ${leg.airline}` : ""}
        {stops ? ` · ${stops}` : ""}
        {leg.durationMin ? ` · ${formatDuration(leg.durationMin)}` : ""} · {formatCzk(leg.priceCzk)} / os.
      </span>
      <a href={booking.primary.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-forest">
        {booking.primary.label}
      </a>
    </div>
  );
}

function OptionCard({ option, adults }: { option: OpenJawOption; adults: number }) {
  const verdict = VERDICT[option.verdict];
  return (
    <li className={`rounded-2xl border p-4 ${option.verdict === "recommended" ? "border-forest" : "border-line"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold">
          Zpět do {originGenitive(option.returnAirport)} <span className="font-normal text-muted">({option.returnAirport})</span>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${verdict.className}`}>{verdict.label}</span>
      </div>
      <div className="mt-1 text-[15px]">
        {option.totalCzk !== undefined ? (
          <>
            Celkem <strong>{formatCzk(option.totalCzk)}</strong>
            {adults > 1 ? ` za ${adults} osoby` : ""} {option.ground && option.ground.priceCzk > 0 ? "včetně dopravy" : ""}
          </>
        ) : (
          <>
            Letenky <strong>{formatCzk(option.flightsPerPersonCzk * adults)}</strong> + doprava domů (neznámá)
          </>
        )}
      </div>
      <ul className="m-0 mt-2 list-disc pl-5 text-[14px] text-body">
        {option.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-1.5 border-t border-line-soft pt-3">
        <LegLine label="Tam" leg={option.outbound} adults={adults} />
        <LegLine label="Zpět" leg={option.inbound} adults={adults} />
      </div>
    </li>
  );
}
