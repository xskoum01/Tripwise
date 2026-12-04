"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import type { CatalogueOffer, ScanSummary } from "@/lib/discovery/types";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { useFavourites } from "@/lib/favourites/favourites";
import { groupByDestination, interestScore, isHighlightWorthy } from "@/lib/discovery/browse";
import { formatCzk, formatRelative, pluralCz } from "@/lib/format/czech";
import { usePreferences } from "@/lib/preferences/preferences";
import { useSavedSearches, type SavedSearch } from "@/lib/savedSearches/useSavedSearches";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import { chipsForRequest } from "@/lib/search/requestChips";
import type { BatchItemStatus } from "@/lib/savedSearches/batchRunner";
import { blankDraft, draftFromSavedSearch } from "@/lib/watch/drafts";
import { matchRule, usableOffers } from "@/lib/watch/matching";
import type { WatchRule, WatchRuleDraft } from "@/lib/watch/model";
import { unreadEvents } from "@/lib/watch/state";
import { useWatch, useWatchCheck } from "@/lib/watch/store";
import { BatchRunPanel } from "@/components/BatchRunPanel";
import { DestinationCard } from "@/components/trips/DestinationCard";
import { BellIcon, ChevronDownIcon, InfoIcon, PlusIcon, RefreshIcon } from "@/components/ui/icons";
import { RuleCard } from "./RuleCard";
import { RuleOffersSheet } from "./RuleOffersSheet";
import { Sparkline } from "./Sparkline";
import { WatchDialog, type WatchDialogState } from "./WatchDialog";
import { WatchEventsSection } from "./WatchEventsSection";
import { ROUTES, searchPath } from "@/lib/routes";

type CatalogueResponse = { offers: CatalogueOffer[]; photos: PhotoMap; lastScan?: ScanSummary; priceInsights?: Record<string, PriceInsight[]> };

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

const GRID = { gridTemplateColumns: "repeat(auto-fill, minmax(min(340px, 100%), 1fr))" };

function RuleSection({ id, title, hint, rules, children }: { id: string; title: string; hint?: string; rules: WatchRule[]; children: (rule: WatchRule) => ReactNode }) {
  if (rules.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mt-14">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
          {title} <span className="text-muted">({rules.length})</span>
        </h2>
        {hint && <span className="text-sm text-muted">{hint}</span>}
      </div>
      <div className="grid items-start gap-4" style={GRID}>
        {rules.map(children)}
      </div>
    </section>
  );
}

export function WatchPage() {
  const { items: favourites } = useFavourites();
  const { preferences } = usePreferences();
  const { searches, remove: removeSearch, refresh } = useSavedSearches();
  const watch = useWatch();
  const { state } = watch;
  const [batchStatuses, setBatchStatuses] = useState<Record<string, BatchItemStatus>>({});
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [editor, setEditor] = useState<WatchDialogState>(null);
  const [offersOf, setOffersOf] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reads the stored catalogue snapshot only (free: no provider search, no credits). Every
  // "Zkontrolovat" button uses this — a catalogue comparison, never a fresh airline price check.
  const loadCatalogue = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch("/api/discovery", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setCatalogue((await res.json()) as CatalogueResponse);
      setNow(new Date());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadCatalogue(), 0);
    return () => clearTimeout(timer);
  }, [loadCatalogue]);

  useWatchCheck(catalogue?.offers);

  const pool = useMemo(() => {
    const ruleSnapshots = state.rules.flatMap((rule) => (rule.kind === "exact-flight" ? [rule.exact.snapshot] : []));
    return usableOffers([...ruleSnapshots, ...favourites.map((f) => f.snapshot), ...(catalogue?.offers ?? [])], now);
  }, [state.rules, favourites, catalogue, now]);
  const matches = useMemo(() => (catalogue ? Object.fromEntries(state.rules.map((rule) => [rule.id, matchRule(rule, pool, now)])) : {}), [state.rules, pool, now, catalogue]);
  const poolById = useMemo(() => new Map(pool.map((offer) => [offer.id, offer] as const)), [pool]);

  const unread = unreadEvents(state);
  const unreadByRule = unread.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.ruleId]: (acc[e.ruleId] ?? 0) + 1 }), {});
  const active = state.rules.filter((rule) => rule.status === "active");
  const inactive = state.rules.filter((rule) => rule.status !== "active").sort((a, b) => (a.status === b.status ? b.updatedAt.localeCompare(a.updatedAt) : a.status === "paused" ? -1 : 1));
  const lastCheck = state.rules.reduce<string | undefined>((latest, rule) => (rule.lastCheckedAt && (!latest || rule.lastCheckedAt > latest) ? rule.lastCheckedAt : latest), undefined);

  const newOffers = groupByDestination(
    (catalogue?.offers ?? [])
      .filter((o) => now.getTime() - new Date(o.firstSeenAt).getTime() < 48 * 3600 * 1000 && isHighlightWorthy(o))
      .sort((a, b) => interestScore(b) - interestScore(a)),
  ).slice(0, 6);

  function save(draft: WatchRuleDraft) {
    if (editor?.mode === "edit") {
      watch.edit(editor.rule.id, { title: draft.title, titleAuto: draft.titleAuto, criteria: draft.criteria, kind: draft.kind });
      setNotice(`Hlídač „${draft.title}“ je upravený.`);
    } else {
      const existing = watch.equivalentRule(draft);
      watch.add(draft);
      setNotice(existing ? `Stejný hlídač už máš: „${existing.title}“. Nový jsme nevytvářeli.` : `Hlídač „${draft.title}“ je uložený a hned ho kontrolujeme.`);
    }
    setEditor(null);
    // Re-check against the catalogue right away (free read of the stored snapshot).
    void loadCatalogue();
  }

  const card = (rule: WatchRule) => (
    <RuleCard
      key={rule.id}
      rule={rule}
      match={matches[rule.id]}
      history={rule.kind === "exact-flight" ? state.offerHistory[rule.exact.offerId] : state.ruleHistory[rule.id]}
      unread={unreadByRule[rule.id] ?? 0}
      now={now}
      checking={loading}
      onShowOffers={() => setOffersOf(rule.id)}
      onEdit={() => setEditor({ mode: "edit", rule })}
      onCheck={() => void loadCatalogue()}
      onPause={() => watch.setStatus(rule.id, "paused")}
      onResume={() => {
        watch.setStatus(rule.id, "active");
        void loadCatalogue();
      }}
      onEnd={() => {
        if (window.confirm(`Ukončit hlídač „${rule.title}“? Přestaneme ho kontrolovat; historie a upozornění zůstanou.`)) watch.setStatus(rule.id, "ended");
      }}
      onDelete={() => {
        if (window.confirm(`Smazat hlídač „${rule.title}“ i s jeho upozorněními? Tohle nejde vrátit.`)) watch.remove(rule.id);
      }}
    />
  );

  return (
    <main className="mx-auto max-w-site px-4 pb-24 pt-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Hlídač letenek</h1>
          <p className="m-0 mt-2 text-[17px] text-muted">Hlídej konkrétní let nebo cestovní příležitost — destinaci, typ dovolené, cokoliv levného. Ukážeme ti, až se objeví něco, co sedí.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void loadCatalogue()}
            disabled={loading}
            className="inline-flex min-h-12 items-center gap-2 rounded-[14px] border border-line-strong bg-white px-4 py-3 font-semibold text-ink disabled:opacity-70"
          >
            <RefreshIcon />
            {loading ? "Kontrolujeme…" : "Zkontrolovat vše"}
          </button>
          <button type="button" onClick={() => setEditor({ mode: "create", draft: blankDraft(preferences) })} className="inline-flex min-h-12 items-center gap-2 rounded-[14px] border-0 bg-forest px-5 py-3 font-semibold text-white">
            <PlusIcon />
            Nový hlídač
          </button>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Aktivní hlídači" value={String(active.length)} />
        <Stat label="Nové příležitosti" value={String(unread.length)} highlight />
        <Stat label="Uložená hledání" value={String(searches.length)} />
        <Stat label="Poslední kontrola" value={lastCheck ? formatRelative(lastCheck, now) : "zatím ne"} />
      </div>

      <div className="mt-4 flex gap-3 rounded-[18px] border border-line bg-paper px-5 py-4 text-[15px] leading-relaxed text-body">
        <InfoIcon size={20} className="mt-0.5 flex-none text-forest" />
        <p className="m-0">
          <b>Jak hlídání funguje:</b> hlídače porovnáváme s nabídkami, které už jsou v{" "}
          <Link href="/#katalog" className="text-forest">
            katalogu
          </Link>{" "}
          — při otevření této stránky, na úvodní stránce a tlačítky „Zkontrolovat“. Taková kontrola nic nestojí a nehledá nové ceny u aerolinek; ceny jsou orientační a u každé uvidíš, kdy byla zjištěna.
          Aktivní hledání u poskytovatelů spouštíš jen ty, ve vyhledávači nebo u uloženého hledání. Hlídače jsou uložené jen v tomto prohlížeči a když je Tripwise zavřený, nic nehlídáme — žádné e-maily ani notifikace.
        </p>
      </div>

      {notice && (
        <p role="status" className="m-0 mt-4 rounded-[18px] bg-forest-soft px-5 py-3.5 text-[15px] font-medium text-forest-dark">
          {notice}
        </p>
      )}
      {failed && <p className="m-0 mt-4 rounded-[18px] bg-danger-bg px-5 py-3.5 text-[15px] font-medium text-danger-fg">Katalog se nepodařilo načíst. Zkus „Zkontrolovat vše“ za chvíli.</p>}

      <WatchEventsSection events={state.events} rules={state.rules} offers={poolById} now={now} onRead={(keys) => watch.markRead(keys)} />

      {state.rules.length === 0 && (
        <section className="mt-14 rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-10 text-center text-muted">
          <p className="m-0 mb-1 font-display text-2xl font-bold text-ink">Zatím nic nehlídáš</p>
          <p className="mx-auto m-0 max-w-xl">
            V detailu výletu klikni na <b className="text-ink">„Hlídat cenu“</b>, ve vyhledávači na <b className="text-ink">„Hlídat toto hledání“</b>, nebo si vytvoř vlastní hlídač tlačítkem <b className="text-ink">„Nový hlídač“</b>.
          </p>
        </section>
      )}

      <RuleSection id="wa-h" title="Aktivní hlídači" rules={active}>
        {card}
      </RuleSection>
      {inactive.length > 0 && (
        <details className="group mt-10 rounded-[22px] border border-line bg-paper">
          <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-5 py-3">
            <span className="font-display text-[22px] font-bold">
              Pozastavené a ukončené <span className="text-muted">({inactive.length})</span>
            </span>
            <ChevronDownIcon size={18} className="flex-none transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid items-start gap-4 border-t border-line p-4" style={GRID}>
            {inactive.map(card)}
          </div>
        </details>
      )}

      <section aria-labelledby="ss-h" className="mt-14">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ss-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
            Uložená hledání
          </h2>
          <span className="text-sm text-muted">Nejsou to hlídače: spouštíš je ručně (aktivní hledání u poskytovatelů) · z každého můžeš udělat hlídač</span>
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
                const watched = state.rules.some((rule) => rule.source?.type === "saved-search" && rule.source.ref === search.id);
                return (
                  <article key={search.id} className="flex min-w-0 flex-col gap-3.5 rounded-[22px] border border-line bg-white p-[22px]">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="m-0 break-words font-display text-[21px] font-bold leading-[1.2]">{search.title}</h3>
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
                    <div className="mt-auto flex flex-wrap items-center gap-2.5 border-t border-line-soft pt-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Smazat uložené hledání „${search.title}“?`)) removeSearch(search.id);
                        }}
                        className="min-h-11 border-0 bg-transparent p-0 text-sm font-semibold text-muted hover:text-danger-fg"
                      >
                        Smazat
                      </button>
                      <span className="ml-auto flex flex-wrap gap-2">
                        {watched ? (
                          <span className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-semibold text-forest">
                            <BellIcon size={16} /> Hlídáno
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditor({ mode: "create", draft: draftFromSavedSearch(search, preferences) })}
                            className="min-h-11 rounded-xl border border-line-strong bg-white px-3.5 text-[15px] font-semibold text-ink"
                          >
                            Hlídat toto hledání
                          </button>
                        )}
                        <Link href={searchPath({ q: search.wish, saved: search.id })} className="inline-flex min-h-11 items-center rounded-xl bg-ink px-3.5 text-[15px] font-semibold text-white no-underline hover:text-white">
                          Spustit hledání
                        </Link>
                      </span>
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
            <span className="text-sm text-muted">
              {newOffers.length} {pluralCz(newOffers.length, "destinace", "destinace", "destinací")} z posledních 48 hodin
            </span>
          </div>
          <div className="grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
            {newOffers.map((group) => (
              <div key={group.key} className="min-w-0">
                <DestinationCard offer={group.primary} otherDates={group.others} photo={catalogue.photos[group.primary.destinationCode]} now={now.toISOString()} insight={catalogue.priceInsights?.[group.primary.id]?.[0]} />
              </div>
            ))}
          </div>
        </section>
      )}

      <WatchDialog state={editor} onSave={(draft) => save(draft)} onClose={() => setEditor(null)} />
      <RuleOffersSheet
        rule={offersOf ? (state.rules.find((rule) => rule.id === offersOf) ?? null) : null}
        match={offersOf ? matches[offersOf] : undefined}
        history={(() => {
          const rule = offersOf ? state.rules.find((r) => r.id === offersOf) : undefined;
          return rule?.kind === "exact-flight" ? state.offerHistory[rule.exact.offerId] : rule ? state.ruleHistory[rule.id] : undefined;
        })()}
        observations={offersOf ? state.ruleObservations[offersOf] : undefined}
        priceInsights={catalogue?.priceInsights}
        now={now}
        onClose={() => setOffersOf(null)}
      />
    </main>
  );
}
