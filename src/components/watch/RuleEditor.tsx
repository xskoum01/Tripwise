"use client";

import { useId, useState, type ReactNode } from "react";
import { ORIGIN_OPTIONS } from "@/lib/preferences/preferences";
import type { OriginAirport } from "@/lib/search/types";
import { HOLIDAY_LABEL, KIND_HINT, KIND_LABEL } from "@/lib/watch/describe";
import type { GeoScope, HolidayType, WatchCriteria, WatchDates, WatchRuleDraft } from "@/lib/watch/model";
import { SCOPE_LABEL } from "@/lib/watch/scope";

/**
 * Create / edit form of a watch rule. Works on a draft; nothing is stored
 * until "Uložit hlídače". Fields that are fixed by the watched flight (exact
 * flight) or by the Eurotrip are not shown.
 */

const FLEXIBLE_KINDS = ["destination", "holiday", "opportunity"] as const;
const inputCls = "min-h-11 w-full rounded-xl border border-line-strong bg-white px-3 py-2.5 text-[15px] text-ink";
const labelCls = "mb-1.5 block text-sm font-semibold text-body";

function Field({ label, htmlFor, children, hint }: { label: string; htmlFor?: string; children: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelCls}>
          {label}
        </label>
      ) : (
        <span className={labelCls}>{label}</span>
      )}
      {children}
      {hint && <p className="m-0 mt-1 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

const numberOrUndefined = (value: string) => (value.trim() === "" || !Number.isFinite(Number(value)) ? undefined : Math.max(0, Math.round(Number(value))));
const monthOf = (dates: WatchDates) => (dates.mode === "month" ? dates.month : dates.mode === "window" ? dates.from.slice(0, 7) : "");

export function RuleEditor({ initial, mode, onSave, onCancel }: { initial: WatchRuleDraft; mode: "create" | "edit"; onSave: (draft: WatchRuleDraft) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<WatchRuleDraft>(initial);
  const c = draft.criteria;
  const set = (patch: Partial<WatchCriteria>) => setDraft((d) => ({ ...d, criteria: { ...d.criteria, ...patch } }));
  const flexible = draft.kind !== "exact-flight" && draft.kind !== "eurotrip";
  const [destinationText, setDestinationText] = useState(c.destination?.label ?? "");
  const [error, setError] = useState<string | null>(null);

  function setDates(next: WatchDates) {
    set({ dates: next });
  }

  function submit() {
    const criteria = { ...draft.criteria };
    if (flexible) {
      const text = destinationText.trim();
      // Unchanged text keeps the precise destination (airport codes); edited text matches a city, country or airport code.
      criteria.destination = !text ? undefined : text === initial.criteria.destination?.label ? initial.criteria.destination : { label: text, place: text };
    }
    if (!draft.title.trim()) return setError("Pojmenuj hlídače.");
    if (draft.kind === "destination" && !criteria.destination) return setError("Vyplň destinaci.");
    if (draft.kind === "opportunity" && criteria.targetPriceCzk === undefined) return setError("U příležitostí nastav cenu, do které tě máme upozorňovat.");
    if (criteria.minNights !== undefined && criteria.maxNights !== undefined && criteria.minNights > criteria.maxNights) return setError("Minimum nocí je větší než maximum.");
    if (criteria.dates.mode === "window" && (!criteria.dates.from || !criteria.dates.to || criteria.dates.from > criteria.dates.to)) return setError("Zkontroluj termín: „od“ musí být před „do“.");
    if (criteria.dates.mode === "month" && !criteria.dates.month) return setError("Vyber měsíc.");
    setError(null);
    onSave({ ...draft, title: draft.title.trim(), criteria });
  }

  function toggleOrigin(code: OriginAirport) {
    set({ origins: c.origins.includes(code) ? c.origins.filter((o) => o !== code) : [...c.origins, code] });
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
      {mode === "create" && flexible && (
        <fieldset className="m-0 border-0 p-0">
          <legend className={labelCls}>Co hlídat</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {FLEXIBLE_KINDS.map((kind) => (
              <label key={kind} className={`flex cursor-pointer flex-col gap-1 rounded-2xl border px-3.5 py-3 ${draft.kind === kind ? "border-forest bg-forest-soft" : "border-line-strong bg-white"}`}>
                <span className="flex items-center gap-2 text-[15px] font-semibold">
                  <input type="radio" name={`${id}-kind`} checked={draft.kind === kind} onChange={() => setDraft((d) => ({ ...d, kind }) as WatchRuleDraft)} className="h-4 w-4" />
                  {KIND_LABEL[kind]}
                </span>
                <span className="text-[13px] leading-snug text-muted">{KIND_HINT[kind]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!flexible && <p className="m-0 rounded-2xl bg-paper px-4 py-3 text-sm text-body">{KIND_HINT[draft.kind]}</p>}

      <Field label="Název" htmlFor={`${id}-title`}>
        <input id={`${id}-title`} value={draft.title} maxLength={80} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className={inputCls} />
      </Field>

      {flexible && (
        <>
          <fieldset className="m-0 border-0 p-0">
            <legend className={labelCls}>Odlet z</legend>
            <div className="flex flex-wrap gap-2">
              {ORIGIN_OPTIONS.map((o) => (
                <label key={o.code} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[15px] font-medium ${c.origins.includes(o.code) ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white"}`}>
                  <input type="checkbox" checked={c.origins.includes(o.code)} onChange={() => toggleOrigin(o.code)} className="h-4 w-4" />
                  {o.label}
                </label>
              ))}
            </div>
            <p className="m-0 mt-1 text-[13px] text-muted">{c.origins.length === 0 ? "Žádné nevybrané = z kteréhokoli letiště." : "Hlídáme jen lety z vybraných letišť."}</p>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={draft.kind === "destination" ? "Destinace" : "Destinace (volitelně)"} htmlFor={`${id}-dest`} hint="Město, země nebo kód letiště, např. Barcelona, Itálie, BCN.">
              <input id={`${id}-dest`} value={destinationText} onChange={(e) => setDestinationText(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Typ dovolené" htmlFor={`${id}-type`}>
              <select id={`${id}-type`} value={c.holidayType} onChange={(e) => set({ holidayType: e.target.value as HolidayType })} className={inputCls}>
                {(Object.keys(HOLIDAY_LABEL) as HolidayType[]).map((type) => (
                  <option key={type} value={type}>
                    {HOLIDAY_LABEL[type]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Oblast" htmlFor={`${id}-scope`}>
              <select id={`${id}-scope`} value={c.scope} onChange={(e) => set({ scope: e.target.value as GeoScope })} className={inputCls}>
                {(Object.keys(SCOPE_LABEL) as GeoScope[]).map((scope) => (
                  <option key={scope} value={scope}>
                    {SCOPE_LABEL[scope]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Termín" htmlFor={`${id}-dates`}>
              <select
                id={`${id}-dates`}
                value={c.dates.mode}
                onChange={(e) => {
                  const m = e.target.value as WatchDates["mode"];
                  if (m === "any") setDates({ mode: "any" });
                  if (m === "month") setDates({ mode: "month", month: monthOf(c.dates) });
                  if (m === "window") setDates({ mode: "window", from: c.dates.mode === "exact" ? c.dates.departDate : "", to: c.dates.mode === "exact" ? c.dates.returnDate : "" });
                  if (m === "exact") setDates({ mode: "exact", departDate: c.dates.mode === "window" ? c.dates.from : "", returnDate: c.dates.mode === "window" ? c.dates.to : "" });
                }}
                className={inputCls}
              >
                <option value="any">Kdykoli</option>
                <option value="month">Měsíc</option>
                <option value="window">Odlet v období</option>
                <option value="exact">Přesné datum</option>
              </select>
            </Field>
          </div>

          {c.dates.mode === "month" && (
            <Field label="Měsíc odletu" htmlFor={`${id}-month`}>
              <input id={`${id}-month`} type="month" value={c.dates.month} onChange={(e) => setDates({ mode: "month", month: e.target.value })} className={inputCls} />
            </Field>
          )}
          {c.dates.mode === "window" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Odlet od" htmlFor={`${id}-from`}>
                <input id={`${id}-from`} type="date" value={c.dates.from} onChange={(e) => c.dates.mode === "window" && setDates({ ...c.dates, from: e.target.value, label: undefined })} className={inputCls} />
              </Field>
              <Field label="Odlet do" htmlFor={`${id}-to`}>
                <input id={`${id}-to`} type="date" value={c.dates.to} onChange={(e) => c.dates.mode === "window" && setDates({ ...c.dates, to: e.target.value, label: undefined })} className={inputCls} />
              </Field>
            </div>
          )}
          {c.dates.mode === "exact" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Odlet" htmlFor={`${id}-dep`}>
                <input id={`${id}-dep`} type="date" value={c.dates.departDate} onChange={(e) => c.dates.mode === "exact" && setDates({ ...c.dates, departDate: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Návrat" htmlFor={`${id}-ret`}>
                <input id={`${id}-ret`} type="date" value={c.dates.returnDate} onChange={(e) => c.dates.mode === "exact" && setDates({ ...c.dates, returnDate: e.target.value })} className={inputCls} />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Nocí od" htmlFor={`${id}-minn`}>
              <input id={`${id}-minn`} type="number" inputMode="numeric" min={1} max={60} value={c.minNights ?? ""} onChange={(e) => set({ minNights: numberOrUndefined(e.target.value) })} className={inputCls} />
            </Field>
            <Field label="Nocí do" htmlFor={`${id}-maxn`}>
              <input id={`${id}-maxn`} type="number" inputMode="numeric" min={1} max={60} value={c.maxNights ?? ""} onChange={(e) => set({ maxNights: numberOrUndefined(e.target.value) })} className={inputCls} />
            </Field>
            <Field label="Teplota od (°C)" htmlFor={`${id}-temp`}>
              <input id={`${id}-temp`} type="number" inputMode="numeric" min={0} max={45} value={c.minTemperatureC ?? ""} onChange={(e) => set({ minTemperatureC: numberOrUndefined(e.target.value) })} className={inputCls} />
            </Field>
          </div>
        </>
      )}

      <fieldset className="m-0 flex flex-col gap-3 rounded-2xl border border-line p-4">
        <legend className="px-1 text-sm font-semibold text-body">Cena (vždy za osobu)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={flexible ? "Upozornit do ceny (Kč / os.)" : "Cílová cena (Kč / os.)"} htmlFor={`${id}-target`}>
            <input id={`${id}-target`} type="number" inputMode="numeric" min={0} step={100} value={c.targetPriceCzk ?? ""} onChange={(e) => set({ targetPriceCzk: numberOrUndefined(e.target.value) })} className={inputCls} />
          </Field>
          {draft.kind !== "eurotrip" && (
            <fieldset className="m-0 border-0 p-0">
              <legend className={labelCls}>Cena znamená</legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["flight", "Letenka"],
                    ["total", "Celý výlet (odhad)"],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[15px] ${c.budgetKind === value ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white"}`}>
                    <input type="radio" name={`${id}-budget`} checked={c.budgetKind === value} onChange={() => set({ budgetKind: value })} className="h-4 w-4" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Zlevnění aspoň o (%)" htmlFor={`${id}-pct`}>
            <input id={`${id}-pct`} type="number" inputMode="numeric" min={1} max={90} value={c.priceDrop.percent} onChange={(e) => set({ priceDrop: { ...c.priceDrop, percent: numberOrUndefined(e.target.value) ?? 10 } })} className={inputCls} />
          </Field>
          <Field label="a zároveň o (Kč)" htmlFor={`${id}-czk`}>
            <input id={`${id}-czk`} type="number" inputMode="numeric" min={0} step={50} value={c.priceDrop.minCzk} onChange={(e) => set({ priceDrop: { ...c.priceDrop, minCzk: numberOrUndefined(e.target.value) ?? 0 } })} className={inputCls} />
          </Field>
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cestující" htmlFor={`${id}-pax`} hint="Ceny hlídáme za osobu; počet slouží pro odhad celkové útraty.">
          <input id={`${id}-pax`} type="number" inputMode="numeric" min={1} max={9} value={c.passengers} onChange={(e) => set({ passengers: Math.min(9, Math.max(1, numberOrUndefined(e.target.value) ?? 1)) })} className={inputCls} />
        </Field>
        {draft.kind !== "eurotrip" && (
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 self-end text-[15px] font-semibold">
            <input type="checkbox" checked={c.directOnly} onChange={(e) => set({ directOnly: e.target.checked })} className="h-5 w-5" />
            {draft.kind === "exact-flight" ? "Lepší spojení jen přímé" : "Jen přímé lety"}
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 rounded-xl bg-danger-bg px-4 py-3 text-sm font-semibold text-danger-fg">
          {error}
        </p>
      )}

      <div className="sticky bottom-0 -mx-5 flex flex-wrap justify-end gap-2.5 border-t border-line-soft bg-white px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5">
        <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-line-strong bg-white px-4 text-[15px] font-semibold text-ink">
          Zrušit
        </button>
        <button type="submit" className="min-h-11 rounded-xl border-0 bg-forest px-5 text-[15px] font-semibold text-white">
          {mode === "create" ? "Uložit hlídače" : "Uložit změny"}
        </button>
      </div>
    </form>
  );
}
