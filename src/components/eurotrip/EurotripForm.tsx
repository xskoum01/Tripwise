"use client";

import type { ReactNode } from "react";
import { ORIGIN_OPTIONS } from "@/lib/preferences/model";
import { ChevronDownIcon, SlidersIcon } from "@/components/ui/icons";

/** Form state of the Eurotrip planner. `origins: null` = the user's default airports from preferences. */
export type EurotripFormState = {
  origins: string[] | null;
  dateMode: "month" | "range";
  month: string;
  dateFrom: string;
  dateTo: string;
  nightsMin: number;
  nightsMax: number;
  destinations: 2 | 3;
  flightBudget: string;
  returnTo: "same" | "any";
  requiredDestination: string;
  minNightsPerStop: number;
  /** null = the default from preferences. */
  preferDirect: boolean | null;
};

export type Option = { value: string; label: string };

const legend = "mb-2 text-[15px] font-bold";
const field = "block w-full min-w-0 rounded-[10px] border border-line-strong bg-white p-2.5 text-[15px] font-medium text-ink";

function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-xl bg-sand p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([id, text]) => {
        const on = value === id;
        return (
          <button
            key={String(id)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(id)}
            className={`min-h-11 truncate rounded-lg border-0 px-1.5 py-2 text-sm font-semibold transition-colors ${on ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,32,27,.15)]" : "bg-transparent text-body hover:text-ink"}`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

function Fieldset({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={legend}>{title}</legend>
      {children}
      {hint && <p className="m-0 mt-1.5 text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}

const NIGHT_CHOICES = Array.from({ length: 19 }, (_, i) => i + 3);

export function EurotripForm({
  state,
  onChange,
  defaultOrigins,
  defaultPreferDirect,
  months,
  destinationOptions,
  minDate,
  maxDate,
}: {
  state: EurotripFormState;
  onChange: (next: EurotripFormState) => void;
  defaultOrigins: string[];
  defaultPreferDirect: boolean;
  months: Option[];
  destinationOptions: Option[];
  minDate: string;
  maxDate: string;
}) {
  const origins = state.origins ?? defaultOrigins;
  const set = <K extends keyof EurotripFormState>(key: K, value: EurotripFormState[K]) => onChange({ ...state, [key]: value });
  const toggleOrigin = (code: string) => {
    const next = origins.includes(code) ? origins.filter((o) => o !== code) : [...origins, code];
    set("origins", next);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-x-7 gap-y-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))" }}>
        <Fieldset title="Odkud letíš" hint="Prvním dvěma letištím se věnujeme nejdůkladněji.">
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

        <Fieldset title="Kdy">
          <Segmented
            label="Typ termínu"
            value={state.dateMode}
            options={[
              ["month", "Flexibilně v měsíci"],
              ["range", "Od – do"],
            ]}
            onChange={(v) => set("dateMode", v)}
          />
          <div className="mt-2.5">
            {state.dateMode === "month" ? (
              <select aria-label="Měsíc odletu" value={state.month} onChange={(e) => set("month", e.target.value)} className={field}>
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
                  Od
                  <input type="date" value={state.dateFrom} min={minDate} max={maxDate} onChange={(e) => set("dateFrom", e.target.value)} className={field} />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
                  Do
                  <input type="date" value={state.dateTo} min={state.dateFrom || minDate} max={maxDate} onChange={(e) => set("dateTo", e.target.value)} className={field} />
                </label>
              </div>
            )}
          </div>
        </Fieldset>

        <Fieldset title="Délka celé cesty">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
              Nejméně nocí
              <select value={state.nightsMin} onChange={(e) => set("nightsMin", Number(e.target.value))} className={field}>
                {NIGHT_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
              Nejvíc nocí
              <select value={state.nightsMax} onChange={(e) => set("nightsMax", Number(e.target.value))} className={field}>
                {NIGHT_CHOICES.filter((n) => n >= state.nightsMin).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Fieldset>

        <Fieldset title="Počet destinací">
          <Segmented
            label="Počet destinací"
            value={state.destinations}
            options={[
              [2, "2 města"],
              [3, "3 města"],
            ]}
            onChange={(v) => set("destinations", v)}
          />
        </Fieldset>

        <Fieldset title="Rozpočet na letenky" hint="Součet všech letenek na osobu. Prázdné = bez limitu.">
          <label className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={1000}
              max={100000}
              step={500}
              placeholder="např. 6000"
              value={state.flightBudget}
              onChange={(e) => set("flightBudget", e.target.value)}
              aria-label="Rozpočet na letenky na osobu v Kč"
              className={field}
            />
            <span className="text-[15px] font-semibold text-muted">Kč</span>
          </label>
        </Fieldset>
      </div>

      <details className="group rounded-[18px] border border-line bg-paper">
        <summary className="flex min-h-12 items-center justify-between gap-3 px-5 py-3 text-[15px] font-semibold text-ink">
          <span className="inline-flex items-center gap-2">
            <SlidersIcon size={16} />
            Další možnosti
          </span>
          <ChevronDownIcon size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-x-7 gap-y-6 border-t border-line px-5 py-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))" }}>
          <Fieldset title="Návrat" hint="Když necháváš auto na letišti, vrať se na stejné.">
            <Segmented
              label="Návrat"
              value={state.returnTo}
              options={[
                ["same", "Na stejné letiště"],
                ["any", "Na kterékoli vybrané"],
              ]}
              onChange={(v) => set("returnTo", v)}
            />
          </Fieldset>
          <Fieldset title="Musím navštívit">
            <select aria-label="Povinná destinace" value={state.requiredDestination} onChange={(e) => set("requiredDestination", e.target.value)} className={field}>
              <option value="">Je mi to jedno</option>
              {destinationOptions.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </Fieldset>
          <Fieldset title="Nejméně nocí v každém městě">
            <Segmented
              label="Nejméně nocí v každém městě"
              value={state.minNightsPerStop}
              options={[
                [1, "1"],
                [2, "2"],
                [3, "3"],
                [4, "4"],
              ]}
              onChange={(v) => set("minNightsPerStop", v)}
            />
          </Fieldset>
          <Fieldset title="Lety">
            <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
              <input type="checkbox" className="h-[18px] w-[18px]" checked={state.preferDirect ?? defaultPreferDirect} onChange={(e) => set("preferDirect", e.target.checked)} />
              Upřednostnit přímé lety
            </label>
          </Fieldset>
        </div>
      </details>
    </div>
  );
}
