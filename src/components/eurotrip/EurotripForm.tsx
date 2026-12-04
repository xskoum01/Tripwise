"use client";

import { useId, type ReactNode } from "react";
import { EUROTRIP_LIMITS, EUROTRIP_STYLE_OPTIONS, type EurotripDateMode } from "@/lib/eurotrip/defaults";
import type { EurotripFormState } from "@/lib/eurotrip/formState";
import { formatDateCz } from "@/lib/format/czech";
import { ORIGIN_OPTIONS } from "@/lib/preferences/model";
import { ChevronDownIcon, SlidersIcon } from "@/components/ui/icons";

export type Option = { value: string; label: string };

const field = "block w-full min-w-0 rounded-[10px] border border-line-strong bg-white p-2.5 text-[15px] font-medium text-ink";
const sub = "flex min-w-0 flex-col gap-1 text-[13px] text-muted";

function Fieldset({ title, children, hint, className = "" }: { title: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <fieldset className={`m-0 min-w-0 border-0 p-0 ${className}`}>
      <legend className="mb-2 text-[15px] font-bold">{title}</legend>
      {children}
      {hint && <p className="m-0 mt-1.5 text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1 rounded-xl bg-sand p-1">
      {options.map((option) => {
        const on = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.id)}
            className={`min-h-11 rounded-lg border-0 px-2 py-2 text-sm font-semibold transition-colors ${on ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,32,27,.15)]" : "bg-transparent text-body hover:text-ink"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Number with − / + buttons; typing is allowed, the bounds are validated before the search. */
function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const id = useId();
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, (Number.isFinite(value) ? value : min) + delta)));
  const button = "flex h-11 w-11 flex-none items-center justify-center rounded-[10px] border border-line-strong bg-white text-lg font-semibold text-ink disabled:opacity-40";
  return (
    <div className={sub}>
      <label htmlFor={id}>{label}</label>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={`${label}: méně`} disabled={value <= min} onClick={() => step(-1)} className={button}>
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          className={`${field} text-center`}
        />
        <button type="button" aria-label={`${label}: více`} disabled={value >= max} onClick={() => step(1)} className={button}>
          +
        </button>
      </div>
    </div>
  );
}

const DATE_MODES: ReadonlyArray<{ id: EurotripDateMode; label: string }> = [
  { id: "next3", label: "Kdykoliv v následujících 3 měsících" },
  { id: "month", label: "V konkrétním měsíci" },
  { id: "range", label: "V období od – do" },
];

export function EurotripForm({
  state,
  onChange,
  defaultOrigins,
  months,
  rolling,
  bounds,
  maxDestinations,
  destinationNames,
}: {
  state: EurotripFormState;
  onChange: (next: EurotripFormState) => void;
  defaultOrigins: string[];
  months: Option[];
  /** "Kdykoliv…" window (earliest departure → latest return). */
  rolling: { from: string; to: string };
  /** Earliest departure and latest return the providers support. */
  bounds: { from: string; to: string };
  /** Supported maximum of destinations (credit cap). */
  maxDestinations: number;
  destinationNames: string[];
}) {
  const origins = state.origins ?? defaultOrigins;
  const set = <K extends keyof EurotripFormState>(key: K, value: EurotripFormState[K]) => onChange({ ...state, [key]: value });
  const toggleOrigin = (code: string) => set("origins", origins.includes(code) ? origins.filter((o) => o !== code) : [...origins, code]);
  const L = EUROTRIP_LIMITS;
  const listId = useId();
  const lastMonth = months[months.length - 1]?.label;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <Fieldset title="Odkud můžeš cestovat?" hint="Odlet i návrat mohou být na kterémkoliv z vybraných letišť.">
          <div className="flex flex-wrap gap-2">
            {ORIGIN_OPTIONS.map((option) => {
              const on = origins.includes(option.code);
              return (
                <button
                  key={option.code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleOrigin(option.code)}
                  className={`min-h-11 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${on ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white text-body hover:border-ink"}`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </Fieldset>

        <Fieldset
          title="Kdy máš čas?"
          hint={
            state.dateMode === "next3"
              ? `Celá cesta proběhne mezi ${formatDateCz(rolling.from)} a ${formatDateCz(rolling.to)}.`
              : state.dateMode === "month"
                ? `Odlet v tomto měsíci, návrat může vyjít i do dalšího. Ceny umíme hledat zhruba půl roku dopředu${lastMonth ? ` (nejpozději ${lastMonth.toLowerCase()})` : ""}.`
                : `Celá cesta se vejde do zvoleného období. Hledat umíme od ${formatDateCz(bounds.from)} do ${formatDateCz(bounds.to)}.`
          }
        >
          <div role="radiogroup" aria-label="Kdy máš čas" className="flex flex-col gap-1.5">
            {DATE_MODES.map((mode) => (
              <label key={mode.id} htmlFor={`${listId}-${mode.id}`} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2 text-[15px] ${state.dateMode === mode.id ? "border-forest bg-forest-soft font-semibold text-forest-dark" : "border-line-strong bg-white text-body"}`}>
                <input id={`${listId}-${mode.id}`} type="radio" name="eurotrip-date-mode" value={mode.id} checked={state.dateMode === mode.id} onChange={() => set("dateMode", mode.id)} className="h-4 w-4 accent-forest" />
                {mode.label}
              </label>
            ))}
          </div>
          {state.dateMode === "month" && (
            <select aria-label="Měsíc odletu" value={state.month} onChange={(e) => set("month", e.target.value)} className={`${field} mt-2.5`}>
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
          {state.dateMode === "range" && (
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <label className={sub}>
                Nejdřívější odlet
                <input type="date" value={state.dateFrom} min={bounds.from} max={bounds.to} onChange={(e) => set("dateFrom", e.target.value)} className={field} />
              </label>
              <label className={sub}>
                Nejpozdější návrat
                <input type="date" value={state.dateTo} min={state.dateFrom || bounds.from} max={bounds.to} onChange={(e) => set("dateTo", e.target.value)} className={field} />
              </label>
            </div>
          )}
        </Fieldset>

        <Fieldset title="Délka celé cesty" hint={`${L.nights.min}–${L.nights.max} nocí, od prvního odletu po přílet domů.`}>
          <div className="grid grid-cols-2 gap-3">
            <Stepper label="Nejméně nocí" value={state.nightsMin} min={L.nights.min} max={L.nights.max} onChange={(v) => set("nightsMin", v)} />
            <Stepper label="Nejvíce nocí" value={state.nightsMax} min={L.nights.min} max={L.nights.max} onChange={(v) => set("nightsMax", v)} />
          </div>
        </Fieldset>

        <Fieldset title="Počet destinací" hint={`Počítáme jen města, kde přespíš (${L.destinations.min}–${maxDestinations}). Odletové letiště se nepočítá.`}>
          <div className="grid grid-cols-2 gap-3">
            <Stepper label="Nejméně destinací" value={state.destinationsMin} min={L.destinations.min} max={maxDestinations} onChange={(v) => set("destinationsMin", v)} />
            <Stepper label="Nejvíce destinací" value={state.destinationsMax} min={L.destinations.min} max={maxDestinations} onChange={(v) => set("destinationsMax", v)} />
          </div>
        </Fieldset>
      </div>

      <details className="group rounded-[18px] border border-line bg-paper">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-5 py-3 text-[15px] font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <SlidersIcon size={16} />
            Další možnosti
          </span>
          <ChevronDownIcon size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-x-8 gap-y-6 border-t border-line px-5 py-5 md:grid-cols-2">
          <Fieldset title="Musím navštívit" hint="Nepovinné — jedno město, které na trase nesmí chybět.">
            <input
              type="text"
              list={listId}
              autoComplete="off"
              placeholder="Např. Barcelona"
              aria-label="Povinná destinace"
              value={state.requiredDestination}
              onChange={(e) => set("requiredDestination", e.target.value)}
              className={field}
            />
            <datalist id={listId}>
              {destinationNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Fieldset>
          <Fieldset title="Styl cesty" hint="Jen ovlivní pořadí návrhů, nic nevyřadí.">
            <Segmented label="Styl cesty" value={state.style} options={EUROTRIP_STYLE_OPTIONS} onChange={(v) => set("style", v)} />
          </Fieldset>
          <Fieldset title="Nejméně nocí v jedné destinaci">
            <div className="max-w-[260px]">
              <Stepper label="Nocí v každé destinaci" value={state.minNightsPerStop} min={L.minNightsPerStop.min} max={L.minNightsPerStop.max} onChange={(v) => set("minNightsPerStop", v)} />
            </div>
          </Fieldset>
          <Fieldset title="Lety" hint="Přímé lety dostanou přednost, přestupy ale nevylučujeme.">
            <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
              <input type="checkbox" className="h-[18px] w-[18px] accent-forest" checked={state.preferDirect} onChange={(e) => set("preferDirect", e.target.checked)} />
              Upřednostnit přímé lety
            </label>
          </Fieldset>
          <Fieldset title="Maximální cena všech letenek za osobu (nepovinné)" hint="Včetně letu domů. Prázdné = bez limitu." className="md:col-span-2">
            <label className="flex max-w-[320px] items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                placeholder="bez limitu"
                value={state.flightBudget}
                onChange={(e) => set("flightBudget", e.target.value)}
                aria-label="Maximální cena všech letenek za osobu v Kč"
                className={field}
              />
              <span className="text-[15px] font-semibold text-muted">Kč</span>
            </label>
          </Fieldset>
        </div>
      </details>
    </div>
  );
}
