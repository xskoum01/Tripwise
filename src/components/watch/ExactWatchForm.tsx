"use client";

import { useId, useState } from "react";
import { formatCzk, formatShortRange, nightsLabel, originName } from "@/lib/format/czech";
import type { WatchRuleDraft } from "@/lib/watch/model";

/**
 * Monitoring of one exact itinerary (trip detail bell) or one saved Eurotrip.
 * The flights and dates are fixed by the watched trip and never replaced by
 * another itinerary; the user sets only the alerts: target price and what
 * counts as a meaningful decrease.
 */

const field = "block min-h-12 w-full min-w-0 rounded-[12px] border border-line-strong bg-white px-3 py-2.5 text-[16px] text-ink";

type Fields = { title: string; target: string; pct: string; czk: string; pax: string; directOnly: boolean };

const whole = (raw: string): number | undefined | "invalid" => {
  const text = raw.replace(/\s/g, "");
  if (text === "") return undefined;
  return /^\d+$/.test(text) ? Number(text) : "invalid";
};

export function ExactWatchForm({ initial, mode, onSave, onCancel }: { initial: WatchRuleDraft; mode: "create" | "edit"; onSave: (draft: WatchRuleDraft) => void; onCancel: () => void }) {
  const id = useId();
  const c = initial.criteria;
  const [f, setF] = useState<Fields>({
    title: initial.title,
    target: c.targetPriceCzk === undefined ? "" : String(c.targetPriceCzk),
    pct: String(c.priceDrop.percent),
    czk: String(c.priceDrop.minCzk),
    pax: String(c.passengers),
    directOnly: c.directOnly,
  });
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setF((prev) => ({ ...prev, [key]: value }));

  const snapshot = initial.kind === "exact-flight" ? initial.exact.snapshot : undefined;
  const reference = snapshot?.priceCzk ?? initial.baselinePriceCzk;

  function submit() {
    const target = whole(f.target);
    const pct = whole(f.pct);
    const czk = whole(f.czk);
    const pax = whole(f.pax);
    if (!f.title.trim()) return setError("Pojmenuj hlídače.");
    if (target === "invalid" || target === 0) return setError("Cílovou cenu zadej jako kladné celé číslo v Kč, nebo ji nech prázdnou.");
    if (pct === "invalid" || pct === undefined || pct < 1 || pct > 90 || czk === "invalid" || czk === undefined || czk > 100_000) return setError("Práh zlevnění: 1–90 % a 0–100 000 Kč.");
    if (pax === "invalid" || pax === undefined || pax < 1 || pax > 9) return setError("Počet cestujících: 1–9.");
    setError(null);
    onSave({ ...initial, title: f.title.trim(), titleAuto: false, criteria: { ...c, targetPriceCzk: target, priceDrop: { percent: pct, minCzk: czk }, passengers: pax, directOnly: f.directOnly } } as WatchRuleDraft);
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex flex-col gap-5"
    >
      <div className="rounded-[18px] bg-paper px-4 py-3.5 text-[15px] text-body">
        {snapshot ? (
          <>
            <p className="m-0 font-semibold text-ink">
              {originName(snapshot.origin)} → {snapshot.city} · {formatShortRange(snapshot.departDate, snapshot.returnDate)} · {nightsLabel(snapshot.nights)}
            </p>
            <p className="m-0 mt-1 text-sm">
              {snapshot.flight.airline}
              {snapshot.flight.direct ? " · přímý let" : " · s přestupem"} · cena při uložení {formatCzk(snapshot.priceCzk)} / os.
            </p>
          </>
        ) : (
          <p className="m-0 font-semibold text-ink">{initial.kind === "eurotrip" ? initial.eurotrip.title ?? "Uložený Eurotrip" : initial.title}</p>
        )}
        <p className="m-0 mt-2 text-[13px] text-muted">
          {initial.kind === "eurotrip"
            ? "Porovnáváme jen ceny, které Eurotrip uložil — nic nehledáme automaticky."
            : "Hlídáme přesně tyto spoje a termín. Jiný let za ně nikdy nedosadíme — levnější termín nebo lepší spojení ukážeme zvlášť."}
        </p>
      </div>

      <label htmlFor={`${id}-title`} className="flex flex-col gap-1.5 text-[15px] font-bold">
        Název
        <input id={`${id}-title`} value={f.title} maxLength={80} onChange={(e) => set("title", e.target.value)} className={field} />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label htmlFor={`${id}-target`} className="flex flex-col gap-1.5 text-[15px] font-bold">
          Cílová cena za osobu (nepovinné)
          <span className="flex items-center gap-2">
            <input id={`${id}-target`} inputMode="numeric" value={f.target} placeholder="bez cíle" onChange={(e) => set("target", e.target.value)} className={field} />
            <span className="font-semibold text-muted">Kč</span>
          </span>
          <span className="text-[13px] font-normal text-muted">Upozorníme, jakmile cena klesne na cíl nebo pod něj — nezávisle na zlevnění.</span>
        </label>
        <label htmlFor={`${id}-pax`} className="flex flex-col gap-1.5 text-[15px] font-bold">
          Cestující
          <input id={`${id}-pax`} inputMode="numeric" value={f.pax} onChange={(e) => set("pax", e.target.value)} className={field} />
          <span className="text-[13px] font-normal text-muted">Ceny jsou vždy za osobu.</span>
        </label>
      </div>

      <fieldset className="m-0 rounded-[18px] border border-line p-4">
        <legend className="px-1 text-[15px] font-bold">Výrazné zlevnění (musí platit obojí)</legend>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            aspoň o
            <span className="flex items-center gap-2">
              <input inputMode="numeric" value={f.pct} onChange={(e) => set("pct", e.target.value)} className={field} />
              <span className="font-semibold">%</span>
            </span>
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            a zároveň o
            <span className="flex items-center gap-2">
              <input inputMode="numeric" value={f.czk} onChange={(e) => set("czk", e.target.value)} className={field} />
              <span className="font-semibold">Kč</span>
            </span>
          </label>
        </div>
        {reference !== undefined && <p className="m-0 mt-2 text-[13px] text-muted">Porovnáváme s cenou {formatCzk(reference)} / os., po každém upozornění s novou cenou.</p>}
      </fieldset>

      {initial.kind === "exact-flight" && (
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px]">
          <input type="checkbox" checked={f.directOnly} onChange={(e) => set("directOnly", e.target.checked)} className="h-5 w-5 accent-forest" />
          Lepší spojení a jiné termíny nabízet jen s přímými lety
        </label>
      )}

      {error && (
        <p role="alert" className="m-0 rounded-xl bg-danger-bg px-4 py-3 text-sm font-semibold text-danger-fg">
          {error}
        </p>
      )}

      <div className="sticky bottom-0 -mx-5 flex gap-2.5 border-t border-line-soft bg-white px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 sm:-mx-6 sm:justify-end sm:px-6">
        <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-[14px] border border-line-strong bg-white px-4 text-[15px] font-semibold text-ink sm:flex-none">
          Zrušit
        </button>
        <button type="submit" className="min-h-12 flex-[2] rounded-[14px] border-0 bg-forest px-5 text-[15px] font-semibold text-white sm:flex-none">
          {mode === "create" ? "Hlídat tento let" : "Uložit změny"}
        </button>
      </div>
    </form>
  );
}
