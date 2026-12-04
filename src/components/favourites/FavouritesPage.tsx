"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { isExpired } from "@/lib/discovery/catalogue";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { useFavourites, type FavouriteTrip } from "@/lib/favourites/favourites";
import { useCatalogueOffers } from "@/lib/favourites/useCatalogueOffers";
import { formatCzk, formatShortRange, nightsLabel, originGenitive, pluralCz } from "@/lib/format/czech";
import { useSavedSearches } from "@/lib/savedSearches/useSavedSearches";
import { SavedEurotrips } from "@/components/eurotrip/SavedEurotrips";
import { DestinationCard } from "@/components/trips/DestinationCard";
import { ROUTES, tripPath } from "@/lib/routes";

type Row = { fav: FavouriteTrip; offer: CatalogueOffer; inCatalogue: boolean; expired: boolean; delta: number };

function deltaBadge(row: Row) {
  if (!row.inCatalogue || row.expired) return { text: "Nabídka vypršela", cls: "bg-sand text-body" };
  if (row.delta === 0) return { text: "Cena beze změny", cls: "bg-sand text-body" };
  return row.delta < 0
    ? { text: `↓ ${formatCzk(Math.abs(row.delta))} od uložení`, cls: "bg-forest-soft text-forest-dark" }
    : { text: `↑ ${formatCzk(row.delta)} od uložení`, cls: "bg-danger-bg text-danger-fg" };
}

export function FavouritesPage() {
  const { items } = useFavourites();
  const { searches } = useSavedSearches();
  const { offers, photos } = useCatalogueOffers(items.map((item) => item.id));
  const [compare, setCompare] = useState<string[]>([]);
  const [now] = useState(() => new Date().toISOString());

  const rows: Row[] = useMemo(
    () =>
      items.map((fav) => {
        const live = offers.get(fav.id);
        const offer = live ?? fav.snapshot;
        return { fav, offer, inCatalogue: Boolean(live), expired: isExpired(offer, new Date(now)), delta: offer.priceCzk - fav.priceAtSave };
      }),
    [items, offers, now],
  );
  const picked = rows.filter((row) => compare.includes(row.fav.id)).slice(0, 3);
  const n = rows.length;

  return (
    <main className="mx-auto max-w-site px-4 pb-24 pt-8 sm:px-6">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Oblíbené výlety</h1>
          <p className="m-0 mt-2 text-[17px] text-muted">
            {n === 0 ? "Zatím žádné uložené výlety" : `${n} ${pluralCz(n, "uložený výlet", "uložené výlety", "uložených výletů")}`} · změnu ceny vidíš, kdykoli výlet znovu najde objevování nebo
            hledání.
          </p>
        </div>
        <Link href="/" className="inline-flex items-center gap-2 rounded-[14px] border border-line-strong bg-white px-[18px] py-[13px] font-semibold text-ink no-underline">
          Objevit další výlety
        </Link>
      </div>

      {n === 0 ? (
        <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-14 text-center">
          <p className="m-0 mb-2 font-display text-2xl font-bold">Zatím tu nic není</p>
          <p className="m-0 mb-5 text-muted">Klepni na srdíčko u výletu, který tě zaujme. Uložené výlety zůstanou jen v tomto prohlížeči.</p>
          <Link href="/" className="inline-block rounded-[14px] bg-forest px-[22px] py-3.5 font-semibold text-white no-underline hover:text-white">
            Objevovat
          </Link>
        </div>
      ) : (
        <div className="grid gap-x-6 gap-y-8" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
          {rows.map((row) => {
            const on = compare.includes(row.fav.id);
            const badge = deltaBadge(row);
            return (
              <div key={row.fav.id} className="flex min-w-0 flex-col gap-2.5">
                <DestinationCard offer={row.offer} photo={photos[row.offer.destinationCode] ?? row.fav.photo} now={now} />
                <div className="flex items-center justify-between gap-2 px-1">
                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px] font-semibold">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={on}
                      disabled={!on && compare.length >= 3}
                      onChange={() => setCompare((current) => (on ? current.filter((id) => id !== row.fav.id) : [...current, row.fav.id]))}
                    />
                    Porovnat
                  </label>
                  <span className={`rounded-full px-2.5 py-[5px] text-sm font-semibold ${badge.cls}`}>{badge.text}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {n > 0 && (
        <section aria-labelledby="cmp-h" className="mt-[72px]">
          <h2 id="cmp-h" className="m-0 font-display text-[32px] font-bold tracking-[-0.02em]">
            Porovnání
          </h2>
          <p className="m-0 mb-[18px] mt-1.5 text-[15px] text-muted">Vyber až 3 výlety zaškrtnutím „Porovnat“.</p>
          {picked.length >= 2 ? <CompareTable rows={picked} photos={photos} /> : <div className="rounded-3xl border border-dashed border-line-dashed bg-paper p-8 text-center text-muted">Zaškrtni aspoň dva výlety a ukážeme je vedle sebe.</div>}
        </section>
      )}

      <SavedEurotrips />

      <section className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-forest-soft px-7 py-6">
        <div>
          <p className="m-0 mb-1 text-lg font-bold">
            {searches.length === 0 ? "Zatím nemáš uložená hledání" : `Máš ${searches.length} ${pluralCz(searches.length, "uložené hledání", "uložená hledání", "uložených hledání")}`}
          </p>
          <p className="m-0 text-forest-ink">Hledání i hlídané lety najdeš v Hlídači letenek — jedním klikem je spustíš znovu.</p>
        </div>
        <Link href={ROUTES.watchlist} className="rounded-[14px] bg-ink px-5 py-3.5 font-semibold text-white no-underline hover:text-white">
          Otevřít Hlídač letenek
        </Link>
      </section>
    </main>
  );
}

function CompareTable({ rows, photos }: { rows: Row[]; photos: Record<string, { src: string; kind: string } | undefined> }) {
  const min = (f: (r: Row) => number) => Math.min(...rows.map(f));
  const max = (f: (r: Row) => number) => Math.max(...rows.map(f));
  const perNight = (r: Row) => Math.round((r.offer.totalTripEstimateCzk ?? r.offer.priceCzk) / Math.max(1, r.offer.nights) / 10) * 10;
  const temp = (r: Row) => r.offer.weather?.maxTempC ?? -Infinity;

  const lines: Array<{ label: string; cell: (r: Row) => string; best?: (r: Row) => boolean }> = [
    { label: "Zpáteční letenka", cell: (r) => formatCzk(r.offer.priceCzk), best: (r) => r.offer.priceCzk === min((x) => x.offer.priceCzk) },
    { label: "Celý výlet / os.", cell: (r) => (r.offer.totalTripEstimateCzk ? `≈ ${formatCzk(r.offer.totalTripEstimateCzk)}` : "—"), best: (r) => (r.offer.totalTripEstimateCzk ?? Infinity) === min((x) => x.offer.totalTripEstimateCzk ?? Infinity) },
    { label: "Za noc (celkem)", cell: (r) => `≈ ${formatCzk(perNight(r))}`, best: (r) => perNight(r) === min(perNight) },
    { label: "Termín", cell: (r) => `${formatShortRange(r.offer.departDate, r.offer.returnDate)} · ${nightsLabel(r.offer.nights)}` },
    { label: "Odlet", cell: (r) => `z ${originGenitive(r.offer.origin)} (${r.offer.origin}) · ${r.offer.flight.direct ? "přímý" : "s přestupem"} · ${r.offer.flight.airline}` },
    { label: "Teplota přes den", cell: (r) => (r.offer.weather?.maxTempC !== undefined ? `${r.offer.weather.maxTempC} °C` : "neznámá"), best: (r) => temp(r) !== -Infinity && temp(r) === max(temp) },
    { label: "Cena od uložení", cell: (r) => (!r.inCatalogue ? "vypršelo" : r.delta === 0 ? "beze změny" : `${r.delta < 0 ? "−" : "+"}${formatCzk(Math.abs(r.delta))}`), best: (r) => r.delta < 0 && r.delta === min((x) => x.delta) },
  ];

  return (
    <div className="overflow-x-auto rounded-3xl border border-line bg-white">
      <table className="w-full min-w-[640px] border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className="w-[200px] px-6 py-5 text-left align-bottom text-[13px] font-semibold text-muted">
              Srovnání
            </th>
            {rows.map((r) => {
              const photo = photos[r.offer.destinationCode] ?? r.fav.photo;
              return (
                <th key={r.fav.id} scope="col" className="px-4 pb-4 pt-5 text-left align-bottom font-normal">
                  <span className="relative block aspect-[16/10] w-full max-w-[260px] overflow-hidden rounded-[14px] bg-forest">
                    {photo && <Image src={photo.src} alt="" fill sizes="260px" unoptimized={photo.kind === "wikimedia"} className="object-cover" />}
                  </span>
                  <div className="mt-2.5 font-display text-[22px] font-bold">{r.offer.city}</div>
                  <div className="text-sm text-muted">{r.offer.country}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.label} className="border-t border-line-soft">
              <th scope="row" className="px-6 py-3.5 text-left font-semibold text-body">
                {line.label}
              </th>
              {rows.map((r) => {
                const best = line.best?.(r) ?? false;
                return (
                  <td key={r.fav.id} className={`px-4 py-3.5 ${best ? "font-bold" : "font-medium"}`}>
                    {line.cell(r)}
                    {best && <span className="ml-2 rounded-full bg-forest-soft px-2 py-[3px] text-xs font-bold text-forest-dark">nejlepší</span>}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="border-t border-line-soft">
            <th scope="row" className="px-6 py-[18px]" />
            {rows.map((r) => (
              <td key={r.fav.id} className="px-4 py-[18px]">
                <Link href={tripPath(r.fav.id)} className="inline-block rounded-xl bg-forest px-4 py-3 font-semibold text-white no-underline hover:text-white">
                  Otevřít výlet
                </Link>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
