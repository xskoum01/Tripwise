"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { CatalogueOffer, ScanSummary } from "@/lib/discovery/types";
import { useFavourites } from "@/lib/favourites/favourites";
import { useCatalogueOffers } from "@/lib/favourites/useCatalogueOffers";
import { groupByDestination, interestScore, isHighlightWorthy } from "@/lib/discovery/browse";
import { formatCzk, formatDayShort, formatRelative, originName, pluralCz } from "@/lib/format/czech";
import { useSavedSearches, type SavedSearch } from "@/lib/savedSearches/useSavedSearches";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import { chipsForRequest } from "@/lib/search/requestChips";
import type { BatchItemStatus } from "@/lib/savedSearches/batchRunner";
import { BatchRunPanel } from "@/components/BatchRunPanel";
import { DestinationCard } from "@/components/trips/DestinationCard";
import { InfoIcon, PlusIcon } from "@/components/ui/icons";
import { Sparkline } from "./Sparkline";
import { ROUTES, searchPath, tripPath } from "@/lib/routes";

type CatalogueResponse = { offers: CatalogueOffer[]; photos: PhotoMap; lastScan?: ScanSummary };

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-[18px] px-5 py-[18px] ${highlight ? "bg-forest-soft" : "border border-line bg-white"}`}>
      <div className={`text-sm ${highlight ? "text-forest-ink" : "text-muted"}`}>{label}</div>
      <div className={`font-display text-[clamp(24px,3vw,34px)] font-bold ${highlight ? "text-forest-dark" : ""}`}>{value}</div>
    </div>
  );
}

function savedSearchBadge(search: SavedSearch): { text: string; dark: boolean } {
  const history = search.priceHistory ?? [];
  const [latest, previous] = history.filter((run) => run.bestPriceCzk !== undefined);
  if (!search.lastRunAt) return { text: "zatím nespuštěno", dark: false };
  if (!latest) return { text: "bez cenového výsledku", dark: false };
  if (!previous) return { text: `od ${formatCzk(latest.bestPriceCzk)}`, dark: true };
  const delta = (latest.bestPriceCzk ?? 0) - (previous.bestPriceCzk ?? 0);
  if (delta === 0) return { text: "beze změny", dark: false };
  return { text: `${delta < 0 ? "↓" : "↑"} ${formatCzk(Math.abs(delta))}`, dark: delta < 0 };
}

export function WatchPage() {
  const { items, setWatch } = useFavourites();
  const { searches, remove, refresh } = useSavedSearches();
  const [batchStatuses, setBatchStatuses] = useState<Record<string, BatchItemStatus>>({});
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);
  const [now] = useState(() => new Date());
  const watched = useMemo(() => items.filter((item) => item.watch), [items]);
  const { offers, photos } = useCatalogueOffers(watched.map((item) => item.id));

  useEffect(() => {
    let cancelled = false;
    fetch("/api/discovery")
      .then((res) => res.json())
      .then((body: CatalogueResponse) => !cancelled && setCatalogue(body))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = watched.map((fav) => {
    const live = offers.get(fav.id);
    const offer = live ?? fav.snapshot;
    const history = offer.priceHistory.map((p) => p.priceCzk);
    return { fav, offer, live: Boolean(live), history, delta: offer.priceCzk - fav.priceAtSave };
  });
  const cheaper = rows.filter((row) => row.delta < 0).length;
  const newOffers = groupByDestination(
    (catalogue?.offers ?? [])
      .filter((o) => now.getTime() - new Date(o.firstSeenAt).getTime() < 48 * 3600 * 1000 && isHighlightWorthy(o))
      .sort((a, b) => interestScore(b) - interestScore(a)),
  ).slice(0, 6);

  return (
    <main className="mx-auto max-w-site px-4 pb-24 pt-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Hlídač letenek</h1>
          <p className="m-0 mt-2 text-[17px] text-muted">Sleduj ceny uložených výletů a jedním klikem spouštěj uložená hledání znovu.</p>
        </div>
        <Link href={ROUTES.search} className="inline-flex items-center gap-2 rounded-[14px] bg-forest px-5 py-3.5 font-semibold text-white no-underline hover:text-white">
          <PlusIcon />
          Nové hledání
        </Link>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Hlídané lety" value={String(watched.length)} />
        <Stat label="Zlevnilo od uložení" value={`${cheaper} ${pluralCz(cheaper, "let", "lety", "letů")}`} highlight />
        <Stat label="Uložená hledání" value={String(searches.length)} />
        <Stat label="Poslední obnova katalogu" value={catalogue?.lastScan ? formatRelative(catalogue.lastScan.finishedAt, now) : catalogue ? "zatím ne" : "…"} />
      </div>

      <div className="mt-4 flex gap-3 rounded-[18px] border border-line bg-paper px-5 py-4 text-[15px] leading-relaxed text-body">
        <InfoIcon size={20} className="mt-0.5 flex-none text-forest" />
        <p className="m-0">
          <b>Jak hlídání funguje:</b> automatické hlídání na pozadí ani upozornění zatím neběží. Novou cenu hlídaného letu zaznamenáme pokaždé, když trasu znovu najde{" "}
          <Link href="/#katalog" className="text-forest">
            obnovení katalogu
          </Link>{" "}
          nebo tvoje hledání. Uložená hledání spouštíš ručně — Tripwise si pamatuje jejich výsledky a ukáže, jak se cena změnila.
        </p>
      </div>

      <section aria-labelledby="tr-h" className="mt-14">
        <h2 id="tr-h" className="m-0 mb-4 font-display text-[30px] font-bold tracking-[-0.02em]">
          Hlídané lety
        </h2>
        {rows.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-10 text-center text-muted">
            Zatím nic nehlídáš. V detailu výletu klikni na <b className="text-ink">„Hlídat cenu“</b>.
          </div>
        ) : (
          <div className="overflow-hidden rounded-3xl border border-line bg-white">
            {rows.map((row) => {
              const photo = photos[row.offer.destinationCode] ?? row.fav.photo;
              const down = row.delta < 0;
              return (
                <div key={row.fav.id} className="flex flex-wrap items-center gap-x-7 gap-y-4 border-b border-line-soft bg-white px-[22px] py-[18px] transition-colors last:border-b-0 hover:bg-[#FDFCF9]">
                  <div className="flex min-w-0 flex-[1_1_260px] items-center gap-3.5">
                    <span className="relative h-16 w-16 flex-none overflow-hidden rounded-[14px] bg-forest">
                      {photo && <Image src={photo.src} alt="" fill sizes="64px" unoptimized={photo.kind === "wikimedia"} className="object-cover" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[17px] font-bold">
                        {originName(row.offer.origin)} → {row.offer.city}
                      </div>
                      <div className="text-sm text-muted">
                        {formatDayShort(row.offer.departDate)} – {formatDayShort(row.offer.returnDate)} · {row.offer.flight.airline}
                        {!row.live && " · vypršelo z katalogu"}
                      </div>
                    </div>
                  </div>
                  <Sparkline values={row.history} label={`Pozorované ceny (${row.history.length})`} />
                  <div className="flex-[0_0_170px]">
                    <div className="font-display text-[26px] font-bold leading-[1.1]">{formatCzk(row.offer.priceCzk)}</div>
                    <span className={`mt-1 inline-block rounded-full px-2 py-[3px] text-[13px] font-bold ${row.delta === 0 ? "bg-sand text-body" : down ? "bg-forest-soft text-forest-dark" : "bg-danger-bg text-danger-fg"}`}>
                      {row.delta === 0 ? "beze změny" : `${down ? "↓" : "↑"} ${formatCzk(Math.abs(row.delta))} od uložení`}
                    </span>
                    <div className="mt-1 text-xs text-muted">kontrola {formatRelative(row.offer.lastCheckedAt, now)}</div>
                  </div>
                  <div className="flex flex-none items-center gap-2.5">
                    <button type="button" onClick={() => setWatch(row.fav.id, false)} className="min-h-11 rounded-xl border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-ink">
                      Přestat hlídat
                    </button>
                    <Link href={tripPath(row.fav.id)} className="rounded-xl border border-line-strong px-3.5 py-2.5 text-[15px] font-semibold text-ink no-underline">
                      Detail
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="ss-h" className="mt-14">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ss-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
            Uložená hledání
          </h2>
          <span className="text-sm text-muted">Uložená preference hledání · spouštíš je ručně</span>
        </div>
        {searches.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-10 text-center text-muted">
            Zatím žádná. Ve <Link href={ROUTES.search} className="text-forest">vyhledávači</Link> klikni na „Uložit hledání“.
          </div>
        ) : (
          <>
            <div className="mb-4">
              <BatchRunPanel searches={searches} onComplete={refresh} onStatusChange={setBatchStatuses} />
            </div>
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))" }}>
              {searches.map((search) => {
                const badge = savedSearchBadge(search);
                const tags = chipsForRequest(parseTravelWish(search.wish)).map((chip) => chip.label);
                const history = (search.priceHistory ?? []).filter((run) => run.bestPriceCzk !== undefined).map((run) => run.bestPriceCzk as number).reverse();
                const status = batchStatuses[search.id];
                return (
                  <article key={search.id} className="flex flex-col gap-3.5 rounded-[22px] border border-line bg-white p-[22px]">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="m-0 font-display text-[21px] font-bold leading-[1.2]">{search.title}</h3>
                      <span className={`flex-none rounded-full px-2.5 py-[5px] text-[13px] font-bold ${badge.dark ? "bg-forest text-white" : "bg-sand text-body"}`}>{badge.text}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <span key={tag} className="rounded-full bg-canvas px-2.5 py-[5px] text-[13px] font-medium text-body">
                          {tag}
                        </span>
                      ))}
                    </div>
                    {search.lastBestDestination && (
                      <p className="m-0 text-sm text-muted">
                        Naposledy {formatRelative(search.lastRunAt, now)}: {search.lastBestDestination}
                        {search.lastBestPriceCzk !== undefined && ` od ${formatCzk(search.lastBestPriceCzk)}`}
                      </p>
                    )}
                    {history.length >= 2 && <Sparkline values={history} label="Nejlepší cena v jednotlivých spuštěních" />}
                    {status && status !== "done" && <p className="m-0 text-sm font-semibold text-forest">{status === "running" ? "Právě běží…" : status === "waiting" ? "Čeká ve frontě…" : "Spuštění selhalo"}</p>}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2.5 border-t border-line-soft pt-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Smazat uložené hledání „${search.title}“?`)) remove(search.id);
                        }}
                        className="border-0 bg-transparent p-0 text-sm font-semibold text-muted hover:text-danger-fg"
                      >
                        Smazat
                      </button>
                      <Link href={searchPath({ q: search.wish, saved: search.id })} className="rounded-xl bg-ink px-3.5 py-[11px] text-[15px] font-semibold text-white no-underline hover:text-white">
                        Spustit hledání
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {newOffers.length > 0 && catalogue && (
        <section aria-labelledby="nm-h" className="mt-14">
          <div className="mb-[18px] flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="nm-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
              Nově objevené výlety
            </h2>
            <span className="text-sm text-muted">Automaticky obnovené nabídky z posledních 48 hodin</span>
          </div>
          <div className="grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
            {newOffers.map((group) => (
              <div key={group.key} className="min-w-0">
                <DestinationCard offer={group.primary} otherDates={group.others} photo={catalogue.photos[group.primary.destinationCode]} now={now.toISOString()} />
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
