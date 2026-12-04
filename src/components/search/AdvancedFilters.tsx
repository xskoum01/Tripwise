"use client";

import { ORIGIN_OPTIONS } from "@/lib/preferences/preferences";
import { formatCzk } from "@/lib/format/czech";
import type { ClearableConstraint, DestinationMode, OriginAirport, TravelSearchRequest } from "@/lib/search/types";

/**
 * Advanced filters ("Rozšířené filtry"). Everything here maps to real
 * search-engine fields (sent as overrides) or to transparent client-side
 * filters over returned results (total trip budget, departure time of day).
 */
export type AdvancedState = {
  origins: OriginAirport[] | null; // null = take from the wish / preferences
  dateFrom: string;
  dateTo: string;
  length: "" | "2-3" | "4-5" | "6-8" | "7-14";
  flightMax: number | null;
  totalMax: number | null;
  directOnly: boolean;
  type: "any" | DestinationMode;
  weather: "any" | "mild" | "warm";
  departTime: "any" | "morning" | "day" | "evening";
};

export const EMPTY_ADVANCED: AdvancedState = {
  origins: null,
  dateFrom: "",
  dateTo: "",
  length: "",
  flightMax: null,
  totalMax: null,
  directOnly: false,
  type: "any",
  weather: "any",
  departTime: "any",
};

/** Engine overrides derived from the advanced filters (only fields the user set). */
export function advancedToOverrides(state: AdvancedState): Partial<TravelSearchRequest> {
  const overrides: Partial<TravelSearchRequest> = {};
  if (state.origins && state.origins.length > 0) overrides.origins = state.origins;
  if (state.dateFrom && state.dateTo && state.dateFrom <= state.dateTo) {
    // "Nejpozději zpět": the whole trip incl. the arrival home fits in the window
    // (the engine narrows the departures to those that can be back in time).
    overrides.dateFrom = state.dateFrom;
    overrides.dateTo = state.dateTo;
    overrides.latestReturn = state.dateTo;
  }
  if (state.length) {
    const [min, max] = state.length.split("-").map(Number);
    overrides.minNights = min;
    overrides.maxNights = max;
  }
  if (state.flightMax !== null) {
    overrides.maxBudget = state.flightMax;
    overrides.budgetType = "flight";
  }
  if (state.directOnly) overrides.directOnly = true;
  if (state.type !== "any") overrides.destinationMode = state.type;
  if (state.weather === "mild") overrides.minTemperatureC = 18;
  if (state.weather === "warm") overrides.minTemperatureC = 25;
  return overrides;
}

/** The filter state after the user removed a chip: the filter behind that chip is switched off too. */
export function clearAdvancedFor(state: AdvancedState, key: ClearableConstraint): AdvancedState {
  switch (key) {
    case "budget":
      return { ...state, flightMax: null };
    case "dates":
      return { ...state, dateFrom: "", dateTo: "" };
    case "length":
      return { ...state, length: "" };
    case "origins":
      return { ...state, origins: null };
    case "destination":
      return { ...state, type: "any" };
    case "weather":
      return { ...state, weather: "any" };
    case "direct":
      return { ...state, directOnly: false };
    default:
      return state;
  }
}

export function activeAdvancedCount(state: AdvancedState): number {
  return [
    state.origins !== null,
    Boolean(state.dateFrom && state.dateTo),
    Boolean(state.length),
    state.flightMax !== null,
    state.totalMax !== null,
    state.directOnly,
    state.type !== "any",
    state.weather !== "any",
    state.departTime !== "any",
  ].filter(Boolean).length;
}

/** Equal-width segmented control — keeps each option group on one tidy row. */
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-xl bg-sand p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([id, text]) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(id)}
            className={`min-h-10 truncate rounded-lg border-0 px-1.5 py-2 text-sm font-semibold transition-colors ${on ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,32,27,.15)]" : "bg-transparent text-body hover:text-ink"}`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

const legend = "mb-2.5 text-[15px] font-bold";
const field = "block w-full min-w-0 rounded-[10px] border border-line-strong bg-white p-2.5 text-[15px] font-medium text-ink";

export function AdvancedFilters({
  state,
  onChange,
  defaultOrigins,
  onApply,
  onReset,
}: {
  state: AdvancedState;
  onChange: (next: AdvancedState) => void;
  defaultOrigins: OriginAirport[];
  onApply: () => void;
  onReset: () => void;
}) {
  const origins = state.origins ?? defaultOrigins;
  const set = <K extends keyof AdvancedState>(key: K, value: AdvancedState[K]) => onChange({ ...state, [key]: value });

  return (
    <div id="adv" className="mt-3 rounded-[22px] border border-line bg-white p-6">
      <div className="grid gap-x-7 gap-y-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))" }}>
        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Letiště odletu</legend>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[15px]">
            {ORIGIN_OPTIONS.map((option) => (
              <label key={option.code} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-[18px] w-[18px]"
                  checked={origins.includes(option.code)}
                  onChange={(event) => set("origins", event.target.checked ? [...origins, option.code] : origins.filter((code) => code !== option.code))}
                />
                {option.label}
              </label>
            ))}
          </div>
          <p className="m-0 mt-2 text-xs text-muted">Neoficiální zdroj Ryanair prohledá najednou nejvýš 2 letiště.</p>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Flexibilní termín</legend>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
              Nejdřív
              <input type="date" value={state.dateFrom} onChange={(event) => set("dateFrom", event.target.value)} className={field} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">
              Nejpozději zpět
              <input type="date" value={state.dateTo} min={state.dateFrom || undefined} onChange={(event) => set("dateTo", event.target.value)} className={field} />
            </label>
          </div>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Délka výletu</legend>
          <select aria-label="Délka výletu" value={state.length} onChange={(event) => set("length", event.target.value as AdvancedState["length"])} className={`${field} p-3`}>
            <option value="">Podle popisu</option>
            <option value="2-3">2–3 noci</option>
            <option value="4-5">4–5 nocí</option>
            <option value="6-8">6–8 nocí</option>
            <option value="7-14">Týden a víc</option>
          </select>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>
            Letenka do <span className="text-forest">{state.flightMax === null ? "podle popisu" : formatCzk(state.flightMax)}</span>
          </legend>
          <input type="range" min={1000} max={10000} step={250} value={state.flightMax ?? 5000} onChange={(event) => set("flightMax", Number(event.target.value))} aria-label="Maximální cena letenky" className="w-full" />
          <div className="flex justify-between text-[13px] text-muted">
            <span>1 000 Kč</span>
            {state.flightMax !== null && (
              <button type="button" onClick={() => set("flightMax", null)} className="border-0 bg-transparent p-0 text-[13px] font-semibold text-forest underline">
                zrušit
              </button>
            )}
            <span>10 000 Kč</span>
          </div>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>
            Celý výlet do <span className="text-forest">{state.totalMax === null ? "bez limitu" : formatCzk(state.totalMax)}</span>
          </legend>
          <input type="range" min={5000} max={40000} step={1000} value={state.totalMax ?? 20000} onChange={(event) => set("totalMax", Number(event.target.value))} aria-label="Maximální cena celého výletu" className="w-full" />
          <div className="flex justify-between text-[13px] text-muted">
            <span>5 000 Kč</span>
            {state.totalMax !== null && (
              <button type="button" onClick={() => set("totalMax", null)} className="border-0 bg-transparent p-0 text-[13px] font-semibold text-forest underline">
                zrušit
              </button>
            )}
            <span>40 000 Kč</span>
          </div>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Lety</legend>
          <label className="flex items-center gap-2.5 text-[15px]">
            <input type="checkbox" className="h-[18px] w-[18px]" checked={state.directOnly} onChange={(event) => set("directOnly", event.target.checked)} />
            Jen přímé lety
          </label>
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Typ destinace</legend>
          <Segmented label="Typ destinace" value={state.type} onChange={(v) => set("type", v)} options={[["any", "Cokoli"], ["sea", "K moři"], ["cityBreak", "Město"], ["warm", "Teplo"]]} />
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Počasí</legend>
          <Segmented label="Počasí" value={state.weather} onChange={(v) => set("weather", v)} options={[["any", "Nevadí"], ["mild", "18 °C+"], ["warm", "25 °C+"]]} />
        </fieldset>

        <fieldset className="m-0 border-0 p-0">
          <legend className={legend}>Čas odletu</legend>
          <Segmented label="Čas odletu" value={state.departTime} onChange={(v) => set("departTime", v)} options={[["any", "Kdykoli"], ["morning", "Ráno"], ["day", "Den"], ["evening", "Večer"]]} />
        </fieldset>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line-soft pt-5">
        <button type="button" onClick={onApply} className="tw-btn rounded-[14px] bg-forest px-5 py-3.5 text-[15px] font-semibold text-white">
          Použít filtry a hledat
        </button>
        <button type="button" onClick={onReset} className="border-0 bg-transparent px-2 py-3 text-[15px] font-semibold text-forest">
          Vymazat filtry
        </button>
        <span className="text-[13px] text-muted">Celkový rozpočet a čas odletu filtrujeme ve výsledcích, ostatní posíláme vyhledávači.</span>
      </div>
    </div>
  );
}
