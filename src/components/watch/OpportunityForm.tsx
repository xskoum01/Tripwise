"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDownIcon, SlidersIcon } from "@/components/ui/icons";
import { formatDateCz } from "@/lib/format/czech";
import { ORIGIN_OPTIONS } from "@/lib/preferences/model";
import type { OriginAirport } from "@/lib/search/types";
import type { GeoScope, TravelType, WatchRuleDraft } from "@/lib/watch/model";
import {
  alertPolicyText,
  autoName,
  draftFromForm,
  evaluateForm,
  formFromDraft,
  monthOptions,
  NIGHT_SUGGESTIONS,
  PERIOD_OPTIONS,
  periodBounds,
  rollingWindow,
  summaryText,
  TRAVEL_TYPE_OPTIONS,
  type FormErrors,
  type OpportunityForm as FormState,
} from "@/lib/watch/opportunity";
import { SCOPE_LABEL, SCOPE_OPTIONS } from "@/lib/watch/scope";
import { formatShortRange } from "@/lib/format/czech";
import { DestinationPicker } from "./DestinationPicker";

/**
 * "Nový hlídač" — one form for every travel opportunity (a destination, a
 * kind of holiday, anything cheap). All criteria are optional except the
 * departure airports; the state, validation, name and summary live in
 * `lib/watch/opportunity.ts`. Nothing is fetched while the form is open.
 */

const field = "block min-h-12 w-full min-w-0 rounded-[12px] border border-line-strong bg-white px-3 py-2.5 text-[16px] text-ink";
const chip = (on: boolean) =>
  `min-h-11 rounded-full border px-3.5 py-2 text-[15px] font-semibold transition-colors ${on ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white text-body hover:border-ink"}`;

function Group({ title, htmlFor, hint, error, errorId, children }: { title: string; htmlFor?: string; hint?: ReactNode; error?: string; errorId?: string; children: ReactNode }) {
  const legend = <span className="mb-2 block text-[15px] font-bold text-ink">{title}</span>;
  return (
    <div className="min-w-0">
      {htmlFor ? <label htmlFor={htmlFor}>{legend}</label> : legend}
      {children}
      {error ? (
        <p id={errorId} role="alert" className="m-0 mt-1.5 text-[13px] font-semibold text-danger-fg">
          {error}
        </p>
      ) : (
        hint && <p className="m-0 mt-1.5 text-[13px] text-muted">{hint}</p>
      )}
    </div>
  );
}

function NumberInput({ id, value, onChange, placeholder, unit, label, invalid }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string; unit?: string; label?: string; invalid?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} ${invalid ? "border-danger-fg" : ""}`}
      />
      {unit && <span className="flex-none text-[15px] font-semibold text-muted">{unit}</span>}
    </span>
  );
}

export function OpportunityForm({ initial, mode, onSave, onCancel }: { initial: WatchRuleDraft; mode: "create" | "edit"; onSave: (draft: WatchRuleDraft) => void; onCancel: () => void }) {
  const id = useId();
  const [now] = useState(() => new Date());
  const [form, setForm] = useState<FormState>(() => formFromDraft(initial, now));
  const [submitted, setSubmitted] = useState(false);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const result = useMemo(() => evaluateForm(form, now, initial.criteria), [form, now, initial.criteria]);
  const months = useMemo(() => monthOptions(now), [now]);
  const bounds = periodBounds(now);
  const rolling = rollingWindow(now);
  const generatedName = autoName(result.criteria);
  const scopeOptions: GeoScope[] = SCOPE_OPTIONS.includes(form.scope) ? SCOPE_OPTIONS : [...SCOPE_OPTIONS, form.scope];

  // Missing values of a period the user just picked are reported only on submit; real mistakes right away.
  const errors: FormErrors = { ...result.errors };
  if (!submitted && form.period === "range" && (!form.from || !form.to)) delete errors.period;
  const errorCount = Object.keys(result.errors).length;

  const toggleOrigin = (code: OriginAirport) => set("origins", form.origins.includes(code) ? form.origins.filter((o) => o !== code) : [...form.origins, code]);
  const toggleType = (type: TravelType) => set("types", form.types.includes(type) ? form.types.filter((t) => t !== type) : [...form.types, type]);

  function submit() {
    setSubmitted(true);
    const { draft } = draftFromForm(form, now, initial);
    if (draft) onSave(draft);
  }

  const err = (key: keyof FormErrors) => (errors[key] ? `${id}-${key}-err` : undefined);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex flex-col"
    >
      <div className="grid gap-x-8 gap-y-6 pb-6 md:grid-cols-2">
        {/* ── Left: where ─────────────────────────────── */}
        <div className="flex min-w-0 flex-col gap-6">
          <Group title="Odkud můžeš letět?" error={errors.origins} errorId={err("origins")} hint="Stačí jedno letiště; nabídky z ostatních nehlídáme.">
            <div role="group" aria-label="Letiště odletu" aria-describedby={err("origins")} className="flex flex-wrap gap-2">
              {ORIGIN_OPTIONS.map((option) => (
                <button key={option.code} type="button" aria-pressed={form.origins.includes(option.code)} onClick={() => toggleOrigin(option.code)} className={chip(form.origins.includes(option.code))}>
                  {option.label} <span className="font-normal opacity-70">{option.code}</span>
                </button>
              ))}
            </div>
          </Group>

          <Group title="Kam chceš cestovat? (nepovinné)" htmlFor={`${id}-dest`} hint="Města, země nebo kódy letišť. Prázdné = kamkoliv.">
            <DestinationPicker inputId={`${id}-dest`} value={form.destinations} onChange={(next) => set("destinations", next)} />
          </Group>

          <Group title="Oblast" htmlFor={`${id}-scope`} error={errors.scope} errorId={err("scope")} hint={form.scope === "south-america" ? "Včetně Střední Ameriky." : undefined}>
            <select id={`${id}-scope`} value={form.scope} aria-describedby={err("scope")} onChange={(e) => set("scope", e.target.value as GeoScope)} className={field}>
              {scopeOptions.map((scope) => (
                <option key={scope} value={scope}>
                  {SCOPE_LABEL[scope]}
                </option>
              ))}
            </select>
            {result.conflicts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => set("scope", "world")} className="min-h-11 rounded-[12px] border border-line-strong bg-white px-3 text-sm font-semibold text-ink">
                  Změnit oblast na Celý svět
                </button>
                <button
                  type="button"
                  onClick={() => set("destinations", form.destinations.filter((d) => !result.conflicts.includes(d)))}
                  className="min-h-11 rounded-[12px] border border-line-strong bg-white px-3 text-sm font-semibold text-ink"
                >
                  Odebrat {result.conflicts.map((d) => d.label).join(", ")}
                </button>
              </div>
            )}
          </Group>

          <Group title="Typ cesty" error={errors.types} errorId={err("types")} hint="Můžeš vybrat víc typů — stačí, když výlet splní jeden z nich.">
            <div role="group" aria-label="Typ cesty" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={form.types.length === 0} onClick={() => set("types", [])} className={chip(form.types.length === 0)}>
                Jakýkoliv
              </button>
              {TRAVEL_TYPE_OPTIONS.map((option) => (
                <button key={option.id} type="button" aria-pressed={form.types.includes(option.id)} title={option.hint} onClick={() => toggleType(option.id)} className={chip(form.types.includes(option.id))}>
                  {option.label}
                </button>
              ))}
            </div>
            {form.weekendOnly && (
              <p className="m-0 mt-2 flex flex-wrap items-center gap-2 text-[13px] text-body">
                Z hledání: jen výlety přes víkend.
                <button type="button" onClick={() => set("weekendOnly", false)} className="min-h-9 border-0 bg-transparent p-0 font-semibold text-forest underline underline-offset-2">
                  Zrušit
                </button>
              </p>
            )}
          </Group>
        </div>

        {/* ── Right: when, how long, how much ─────────── */}
        <div className="flex min-w-0 flex-col gap-6">
          <Group
            title="Kdy?"
            error={errors.period}
            errorId={err("period")}
            hint={
              form.period === "rolling"
                ? `Celá cesta mezi ${formatDateCz(rolling.from)} a ${formatDateCz(rolling.to)} — okno se posouvá každý den.`
                : form.period === "month"
                  ? "Odlet v tomto měsíci, návrat může vyjít i do dalšího. Po skončení měsíce se hlídač ukončí."
                  : form.period === "range"
                    ? "Celá cesta se musí vejít mezi tato data. Po skončení období se hlídač ukončí."
                    : form.period === "long-term"
                      ? "Hlídač běží, dokud ho nepozastavíš nebo neukončíš. Porovnává jen nabídky, které už v katalogu jsou — žádné hledání navíc."
                      : "Původní nastavení termínu tohoto hlídače — ponecháme ho, dokud nevybereš jiné."
            }
          >
            <div role="radiogroup" aria-label="Kdy" className="flex flex-col gap-1.5">
              {form.legacyDates && (
                <label className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2 text-[15px] ${form.period === "legacy" ? "border-forest bg-forest-soft font-semibold text-forest-dark" : "border-line-strong bg-white text-body"}`}>
                  <input type="radio" name={`${id}-period`} checked={form.period === "legacy"} onChange={() => set("period", "legacy")} className="h-4 w-4 accent-forest" />
                  {form.legacyDates.mode === "window"
                    ? `Odlet mezi ${formatDateCz(form.legacyDates.from)} a ${formatDateCz(form.legacyDates.to)}`
                    : `Přesně ${formatShortRange(form.legacyDates.departDate, form.legacyDates.returnDate)}`}
                </label>
              )}
              {PERIOD_OPTIONS.map((option) => (
                <label key={option.id} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2 text-[15px] ${form.period === option.id ? "border-forest bg-forest-soft font-semibold text-forest-dark" : "border-line-strong bg-white text-body"}`}>
                  <input type="radio" name={`${id}-period`} checked={form.period === option.id} onChange={() => set("period", option.id)} className="h-4 w-4 accent-forest" />
                  {option.label}
                </label>
              ))}
            </div>
            {form.period === "month" && (
              <select aria-label="Měsíc odletu" value={form.month} onChange={(e) => set("month", e.target.value)} className={`${field} mt-2.5`}>
                {!months.some((m) => m.value === form.month) && form.month && <option value={form.month}>{form.month}</option>}
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
            {form.period === "range" && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
                  Nejdřívější odlet
                  <input type="date" value={form.from} min={bounds.from} max={bounds.to} onChange={(e) => set("from", e.target.value)} className={field} />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
                  Nejpozdější návrat
                  <input type="date" value={form.to} min={form.from || bounds.from} max={bounds.to} onChange={(e) => set("to", e.target.value)} className={field} />
                </label>
              </div>
            )}
          </Group>

          <Group title="Délka pobytu" error={errors.nights} errorId={err("nights")} hint="Obě pole jsou nepovinná; stejné číslo = přesně tolik nocí.">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted" htmlFor={`${id}-minn`}>
                Nejméně nocí
                <NumberInput id={`${id}-minn`} value={form.minNights} onChange={(v) => set("minNights", v)} placeholder="bez omezení" invalid={Boolean(errors.nights)} />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted" htmlFor={`${id}-maxn`}>
                Nejvíce nocí
                <NumberInput id={`${id}-maxn`} value={form.maxNights} onChange={(v) => set("maxNights", v)} placeholder="bez omezení" invalid={Boolean(errors.nights)} />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
              <span>Tip:</span>
              {NIGHT_SUGGESTIONS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, minNights: String(s.min), maxNights: String(s.max) }))}
                  className="min-h-9 rounded-full border border-line bg-paper px-2.5 text-[13px] font-semibold text-body hover:border-ink"
                >
                  {s.label} {s.min}–{s.max}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Maximální cena zpáteční letenky za osobu (nepovinné)" htmlFor={`${id}-price`} error={errors.maxPrice} errorId={err("maxPrice")} hint="Prázdné = bez limitu. Bez limitu upozorníme jen na výrazné zlevnění nebo nejnižší cenu.">
            <NumberInput id={`${id}-price`} value={form.maxPrice} onChange={(v) => set("maxPrice", v)} placeholder="bez limitu" unit="Kč" invalid={Boolean(errors.maxPrice)} />
          </Group>
        </div>
      </div>

      <details className="group rounded-[18px] border border-line bg-paper" open={Boolean(errors.maxTrip || errors.minTemp || errors.passengers || errors.drop) || undefined}>
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-5 py-3 text-[15px] font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <SlidersIcon size={16} />
            Další možnosti
          </span>
          <ChevronDownIcon size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-x-8 gap-y-5 border-t border-line px-5 py-5 md:grid-cols-2">
          <Group title="Lety">
            <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
              <input type="checkbox" className="h-5 w-5 accent-forest" checked={form.directOnly} onChange={(e) => set("directOnly", e.target.checked)} />
              Pouze přímé lety
            </label>
          </Group>
          <Group title="Nejnižší teplota v destinaci" htmlFor={`${id}-temp`} error={errors.minTemp} errorId={err("minTemp")} hint="Průměrná denní maxima podle klimatu. Bez údaje o počasí výlet nezapočítáme.">
            <NumberInput id={`${id}-temp`} value={form.minTemp} onChange={(v) => set("minTemp", v)} placeholder="nehlídat" unit="°C" invalid={Boolean(errors.minTemp)} />
          </Group>
          <Group title="Odhad ceny celého výletu za osobu" htmlFor={`${id}-trip`} error={errors.maxTrip} errorId={err("maxTrip")} hint="Letenka + ubytování (odhad). Výlet bez odhadu nezapočítáme.">
            <NumberInput id={`${id}-trip`} value={form.maxTrip} onChange={(v) => set("maxTrip", v)} placeholder="bez limitu" unit="Kč" invalid={Boolean(errors.maxTrip)} />
          </Group>
          <Group title="Cestující" htmlFor={`${id}-pax`} error={errors.passengers} errorId={err("passengers")} hint="Ceny hlídáme vždy za osobu; počet použijeme pro celkovou částku.">
            <NumberInput id={`${id}-pax`} value={form.passengers} onChange={(v) => set("passengers", v)} unit="os." invalid={Boolean(errors.passengers)} />
          </Group>
          <Group title="Kdy je zlevnění výrazné" error={errors.drop} errorId={err("drop")} hint="Musí platit obojí. Výchozí: 10 % a 200 Kč za osobu." >
            <div className="grid grid-cols-2 gap-3">
              <NumberInput id={`${id}-pct`} label="Zlevnění aspoň o procent" value={form.dropPercent} onChange={(v) => set("dropPercent", v)} unit="%" invalid={Boolean(errors.drop)} />
              <NumberInput id={`${id}-czk`} label="Zlevnění aspoň o Kč" value={form.dropMinCzk} onChange={(v) => set("dropMinCzk", v)} unit="Kč" invalid={Boolean(errors.drop)} />
            </div>
          </Group>
        </div>
      </details>

      <div className="mt-6">
        <Group title="Název (nepovinné)" htmlFor={`${id}-name`} hint={form.nameTouched ? "Vlastní název — nebudeme ho měnit." : "Navrhujeme podle nastavení; přepiš ho, chceš-li vlastní."}>
          <input
            id={`${id}-name`}
            value={form.nameTouched ? form.name : generatedName}
            maxLength={80}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value, nameTouched: e.target.value.trim() !== "" }))}
            className={field}
          />
        </Group>
      </div>

      <div className="sticky bottom-0 -mx-5 mt-6 border-t border-line-soft bg-white px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 sm:-mx-6 sm:px-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 md:max-w-[62ch]" aria-live="polite">
            <p className="m-0 line-clamp-3 text-[15px] font-semibold leading-snug text-ink md:line-clamp-none">{summaryText(result.criteria)}</p>
            <p className="m-0 mt-1 hidden text-[13px] leading-snug text-muted sm:block">{alertPolicyText(result.criteria)}</p>
            {submitted && errorCount > 0 && (
              <p role="alert" className="m-0 mt-1.5 text-[13px] font-semibold text-danger-fg">
                Zkontroluj {errorCount === 1 ? "zvýrazněné pole" : "zvýrazněná pole"} — hlídač zatím neukládáme.
              </p>
            )}
          </div>
          <div className="flex flex-none gap-2.5">
            <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-[14px] border border-line-strong bg-white px-4 text-[15px] font-semibold text-ink md:flex-none">
              Zrušit
            </button>
            <button type="submit" className="min-h-12 flex-[2] rounded-[14px] border-0 bg-forest px-5 text-[15px] font-semibold text-white md:flex-none">
              {mode === "create" ? "Vytvořit hlídač" : "Uložit změny"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
