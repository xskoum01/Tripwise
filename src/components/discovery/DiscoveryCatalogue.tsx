"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  applyFilters,
  BUDGET_OPTIONS,
  CATEGORY_OPTIONS,
  DEFAULT_FILTERS,
  DURATION_OPTIONS,
  facetsOf,
  groupByDestination,
  type BrowseFilters,
  type SortOrder,
} from "@/lib/discovery/browse";
import { GEO_OPTIONS } from "@/lib/discovery/geography";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { monthLabel, originName, pluralCz } from "@/lib/format/czech";
import { DestinationCard } from "@/components/trips/DestinationCard";
import { ROUTES } from "@/lib/routes";

const SORTS: Array<[SortOrder, string]> = [
  ["recommended", "Doporučené"],
  ["new", "Nejnovější"],
  ["price", "Nejlevnější"],
  ["soon", "Nejdřív odlet"],
];

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="flex flex-[1_1_180px] flex-col gap-1.5 text-[13px] font-semibold text-muted">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-[46px] rounded-xl border border-line-strong bg-white p-3 text-[15px] font-medium text-ink"
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "Čerstvě objevené výlety" — category chips, filters, sorting and the card grid. */
export function DiscoveryCatalogue({ offers, photos, now, priceInsights = {} }: { offers: CatalogueOffer[]; photos: PhotoMap; now: string; priceInsights?: Record<string, PriceInsight[]> }) {
  const [filters, setFilters] = useState<BrowseFilters>(DEFAULT_FILTERS);
  const nowDate = useMemo(() => new Date(now), [now]);
  const facets = useMemo(() => facetsOf(offers), [offers]);
  const visible = useMemo(() => applyFilters(offers, filters, nowDate), [offers, filters, nowDate]);
  // "Nejlevnější" keeps the cheapest date as the headline; otherwise a well-suited stay may lead.
  const groups = useMemo(() => groupByDestination(visible, { priceFirst: filters.sort === "price" }), [visible, filters.sort]);
  const set = <K extends keyof BrowseFilters>(key: K, value: BrowseFilters[K]) => setFilters((current) => ({ ...current, [key]: value }));
  const n = visible.length;
  const d = groups.length;
  const countLabel =
    n === 0
      ? "Žádný výlet neodpovídá filtrům"
      : `${d} ${pluralCz(d, "destinace", "destinace", "destinací")} · ${n} ${pluralCz(n, "termín", "termíny", "termínů")} · skutečné ceny z posledních kontrol`;

  return (
    <section id="katalog" aria-labelledby="grid-h" className="mx-auto max-w-site scroll-mt-6 px-4 pt-20 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="m-0 mb-1.5 text-sm font-semibold uppercase tracking-[0.08em] text-forest">Objevuj</p>
          <h2 id="grid-h" className="m-0 font-display text-[clamp(30px,3.4vw,44px)] font-bold tracking-[-0.02em]">
            Čerstvě objevené výlety
          </h2>
        </div>
        <div role="group" aria-label="Řazení" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full bg-sand p-1">
          {SORTS.map(([id, label]) => {
            const on = filters.sort === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => set("sort", id)}
                className={`min-h-10 flex-none rounded-full border-0 px-4 py-2.5 text-sm font-semibold text-ink ${on ? "bg-white shadow-[0_1px_3px_rgba(22,32,27,.15)]" : "bg-transparent"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div role="group" aria-label="Kategorie" className="no-scrollbar flex gap-2 overflow-x-auto px-0.5 pb-2 pt-0.5">
        {CATEGORY_OPTIONS.map(([id, label]) => {
          const on = filters.category === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => set("category", id)}
              className={`min-h-11 flex-none rounded-full border px-[18px] py-[11px] text-[15px] font-semibold transition-colors ${
                on ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-ink hover:border-ink"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="mb-7 mt-3.5 flex flex-wrap items-end gap-3 rounded-[20px] border border-line bg-paper p-4">
        <Select label="Kam" value={filters.region} onChange={(v) => set("region", v as BrowseFilters["region"])} options={GEO_OPTIONS} />
        <Select label="Odlet z" value={filters.airport} onChange={(v) => set("airport", v)} options={[["all", "Všechna letiště"], ...facets.airports.map((code): [string, string] => [code, `${originName(code)} (${code})`])]} />
        <Select label="Termín" value={filters.period} onChange={(v) => set("period", v)} options={[["all", "Kdykoli"], ...facets.months.map((m): [string, string] => [m, monthLabel(m)])]} />
        <Select label="Rozpočet" value={filters.budget} onChange={(v) => set("budget", v as BrowseFilters["budget"])} options={BUDGET_OPTIONS} />
        <Select label="Délka" value={filters.duration} onChange={(v) => set("duration", v as BrowseFilters["duration"])} options={DURATION_OPTIONS} />
        <button type="button" onClick={() => setFilters((current) => ({ ...DEFAULT_FILTERS, sort: current.sort }))} className="min-h-[46px] flex-none border-0 bg-transparent px-2.5 py-3 text-[15px] font-semibold text-forest">
          Zrušit filtry
        </button>
      </div>

      <p aria-live="polite" className="m-0 mb-4 text-[15px] text-muted">
        {countLabel}
      </p>

      {n > 0 ? (
        <div className="grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
          {groups.map((group, index) => (
            <div key={group.key} className="min-w-0">
              <DestinationCard offer={group.primary} otherDates={group.others} photo={photos[group.primary.destinationCode]} now={now} priority={index < 4} insight={priceInsights[group.primary.id]?.[0]} />
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-14 text-center">
          <p className="m-0 mb-2 font-display text-2xl font-bold">Tuhle kombinaci jsme zatím nenašli</p>
          <p className="m-0 mb-5 text-muted">Uvolni filtry, nebo popiš výlet vyhledávači — prohledá zdroje přímo pro tebe.</p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button type="button" onClick={() => setFilters(DEFAULT_FILTERS)} className="rounded-[14px] border-[1.5px] border-ink bg-white px-5 py-[13px] font-semibold text-ink">
              Zrušit filtry
            </button>
            <Link href={ROUTES.search} className="inline-block rounded-[14px] bg-forest px-[22px] py-3.5 font-semibold text-white no-underline hover:text-white">
              Otevřít vyhledávač
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
