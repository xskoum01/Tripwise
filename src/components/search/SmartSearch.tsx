"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import { isRealPricedItinerary } from "@/lib/discovery/eligibility";
import { offerFromItinerary } from "@/lib/discovery/offerFactory";
import { cardNotesById } from "@/lib/search/cardNotes";
import { rememberOffers } from "@/lib/discovery/recentOffers";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk } from "@/lib/format/czech";
import { currentPreferences, searchDefaults, usePreferences } from "@/lib/preferences/preferences";
import { buildSavedSearchRun } from "@/lib/savedSearches/batchRunner";
import { computeRunComparison, listSavedSearches, recordRun, type SavedSearchRunComparison } from "@/lib/savedSearches/storage";
import { useSavedSearches } from "@/lib/savedSearches/useSavedSearches";
import { chipsForRequest } from "@/lib/search/requestChips";
import type { ClearableConstraint, ItineraryOption, SearchResponse, SearchTripsInput, TravelSearchRequest } from "@/lib/search/types";
import { useTripSearch } from "@/lib/search/useTripSearch";
import { TripResults } from "@/components/TripResults";
import { ArrowRightIcon, ChevronDownIcon, CloseIcon, SlidersIcon, SparkleIcon } from "@/components/ui/icons";
import { WatchSearchButton } from "@/components/watch/WatchSearchButton";
import { activeAdvancedCount, AdvancedFilters, advancedToOverrides, clearAdvancedFor, EMPTY_ADVANCED, type AdvancedState } from "./AdvancedFilters";
import { reappliedConstraints } from "@/lib/search/constraintFields";
import { AlternativesSection, emptyStateCopy, ManualAirlineLinks, ProviderNotice, ResultsGrid, resultTitle, SerpApiNotice, SkeletonGrid, type ResultSort } from "./SearchResultsView";
import { ROUTES, searchPath } from "@/lib/routes";

const EXAMPLES: Array<[string, string]> = [
  ["Na přelom června a července k moři", "Chci na přelomu června a července na 5 dní k moři do 5 000 Kč, odlet Praha nebo Pardubice."],
  ["Prodloužený víkend v Itálii z Brna", "Prodloužený víkend v Itálii někdy v březnu na 3 noci, odlet z Brna nebo Vídně."],
  ["Za teplem v lednu do 3 000 Kč", "V lednu někam za teplem na 4–6 dní, letenka do 3 000 Kč, odlet Praha nebo Vídeň."],
  ["Týden v Řecku v září", "Týden v Řecku v září, celkem do 30 000 Kč, odlet Praha."],
];

const TIME_WINDOWS: Record<AdvancedState["departTime"], [number, number]> = { any: [0, 24], morning: [5, 11], day: [11, 17], evening: [17, 24] };

function hourOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return Number.isFinite(h) ? h + (m || 0) / 60 : 12;
}

function toOffers(trips: ItineraryOption[], now: Date): CatalogueOffer[] {
  const seen = new Set<string>();
  return trips.filter(isRealPricedItinerary).flatMap((trip) => {
    // Offers reused from the catalogue keep their real check time (not "právě teď").
    const offer = offerFromItinerary(trip, { now: trip.checkedAt ? new Date(trip.checkedAt) : now, source: "search", ttlHours: 72 });
    if (seen.has(offer.id)) return [];
    seen.add(offer.id);
    return [offer];
  });
}

function comparisonText(comparison: SavedSearchRunComparison): string {
  switch (comparison.direction) {
    case "down":
      return `Od minulého spuštění uloženého hledání cena klesla o ${formatCzk(Math.abs(comparison.deltaCzk ?? 0))}.`;
    case "up":
      return `Od minulého spuštění uloženého hledání cena stoupla o ${formatCzk(comparison.deltaCzk ?? 0)}.`;
    case "same":
      return "Nejlepší cena je stejná jako při minulém spuštění.";
    case "new":
      return `První cenový výsledek uloženého hledání: ${comparison.currentDestination ?? ""} za ${formatCzk(comparison.currentPriceCzk)}.`;
    default:
      return "Tentokrát jsme pro uložené hledání nenašli žádný výsledek s cenou.";
  }
}

export function SmartSearch() {
  const router = useRouter();
  const params = useSearchParams();
  const initialQuery = params.get("q") ?? "";
  const savedParam = params.get("saved");
  const { preferences } = usePreferences();
  const { response, loading, error, lastInput, run } = useTripSearch();
  const { save } = useSavedSearches();

  const [query, setQuery] = useState(initialQuery);
  const [cleared, setCleared] = useState<ClearableConstraint[]>([]);
  const [budgetTypeOverride, setBudgetTypeOverride] = useState<TravelSearchRequest["budgetType"]>(undefined);
  const [advOpen, setAdvOpen] = useState(false);
  // null = the user has not touched the filters yet: they start from the
  // preferences (e.g. "Jen přímé lety" pre-selected). Any change is explicit.
  const [advancedState, setAdvanced] = useState<AdvancedState | null>(null);
  const preferDirect = preferences.preferDirect;
  const advanced: AdvancedState = useMemo(() => advancedState ?? { ...EMPTY_ADVANCED, directOnly: preferDirect }, [advancedState, preferDirect]);
  const [sort, setSort] = useState<ResultSort>("match");
  const [photos, setPhotos] = useState<PhotoMap>({});
  const [comparison, setComparison] = useState<SavedSearchRunComparison | null>(null);
  const [savedState, setSavedState] = useState<"idle" | "saved">("idle");
  const [searchedAt, setSearchedAt] = useState<string>(() => new Date().toISOString());
  const autoRan = useRef(false);
  const resultsRef = useRef<HTMLElement>(null);

  async function search(options: { wish?: string; cleared?: ClearableConstraint[]; budgetType?: TravelSearchRequest["budgetType"]; advanced?: AdvancedState; savedId?: string | null; refresh?: boolean } = {}) {
    const wish = (options.wish ?? query).trim();
    if (!wish) return;
    const nextCleared = options.cleared ?? cleared;
    const nextBudgetType = "budgetType" in options ? options.budgetType : budgetTypeOverride;
    const adv = options.advanced ?? advancedState ?? { ...EMPTY_ADVANCED, directOnly: searchDefaults(currentPreferences()).directOnlyFilter };
    const overrides = { ...advancedToOverrides(adv), ...(nextBudgetType ? { budgetType: nextBudgetType } : {}) };
    // Preferences are the starting point; the wish and the filters override them in the engine.
    // Read at call time so a search started right after load uses the stored values.
    const defaults = searchDefaults(currentPreferences());
    const input: SearchTripsInput & { refresh?: boolean } = {
      wish,
      adults: defaults.adults,
      ...(options.refresh ? { refresh: true } : {}),
      origins: defaults.origins,
      baggage: defaults.baggage,
      avoidEarlyFlights: defaults.avoidEarlyFlights,
      weekendOnly: false,
      destinationMode: "any",
      intent: "value",
      overrides,
      cleared: nextCleared,
    };
    setComparison(null);
    setSavedState("idle");
    // Bring the (loading) results into view — otherwise nothing visibly changes after submit.
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    router.replace(searchPath({ q: wish }), { scroll: false });
    const result = await run(input);
    if (!result) return;
    const now = new Date();
    setSearchedAt(now.toISOString());

    if (options.savedId) {
      const runRecord = buildSavedSearchRun(options.savedId, result, now.toISOString());
      const history = listSavedSearches().find((s) => s.id === options.savedId)?.priceHistory ?? [];
      setComparison(computeRunComparison(runRecord, history));
      recordRun(options.savedId, runRecord);
    }

    const all = toOffers([...result.results, ...result.relaxedResults, ...result.offTopicResults], now);
    const codes = [...new Set(all.map((o) => o.destinationCode))];
    let photoMap: PhotoMap = {};
    if (codes.length > 0) {
      try {
        const res = await fetch(`/api/destinations/photos?codes=${codes.join(",")}`);
        photoMap = ((await res.json()) as { photos: PhotoMap }).photos ?? {};
      } catch {
        photoMap = {};
      }
    }
    setPhotos(photoMap);
    rememberOffers(all.map((offer) => ({ offer, photo: photoMap[offer.destinationCode] })));
  }

  // Run the search from the URL (homepage hero, saved searches) once on mount.
  useEffect(() => {
    if (autoRan.current || !initialQuery) return;
    autoRan.current = true;
    const timer = setTimeout(() => void search({ wish: initialQuery, savedId: savedParam }), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = useMemo(() => new Date(searchedAt), [searchedAt]);
  const view = useMemo(() => buildView(response, advanced, sort, now), [response, advanced, sort, now]);
  const request = response?.parsedRequest;
  const chips = request ? chipsForRequest(request) : [];
  const showBudgetHint = request?.maxBudget !== undefined;
  const retrying = loading && lastInput !== null && response !== null;
  const advCount = activeAdvancedCount(advanced);

  function removeChip(key: ClearableConstraint) {
    const next = [...new Set([...cleared, key])];
    setCleared(next);
    if (key === "budget") setBudgetTypeOverride(undefined);
    // The filter behind the chip goes off as well, so the panel matches the request.
    const nextAdvanced = clearAdvancedFor(advanced, key);
    if (nextAdvanced !== advanced) setAdvanced(nextAdvanced);
    void search({ cleared: next, advanced: nextAdvanced });
  }

  function applyAdvanced() {
    // Re-applying a filter brings back a constraint whose chip was removed earlier.
    const reapplied = reappliedConstraints(advancedToOverrides(advanced), cleared);
    const next = cleared.filter((constraint) => !reapplied.includes(constraint));
    if (next.length !== cleared.length) setCleared(next);
    void search({ cleared: next });
  }

  function newQuery(wish: string) {
    setQuery(wish);
    setCleared([]);
    setBudgetTypeOverride(undefined);
    void search({ wish, cleared: [], budgetType: undefined });
  }

  function flipBudget() {
    const next = request?.budgetType === "total" ? "flight" : "total";
    setBudgetTypeOverride(next);
    void search({ budgetType: next });
  }

  function saveSearch() {
    save(query.trim());
    setSavedState("saved");
  }

  return (
    <main className="mx-auto max-w-site px-4 pb-24 pt-6 sm:px-6">
      <section aria-labelledby="s-h" className="mx-auto max-w-[920px] pb-2 pt-8 text-center">
        <p className="m-0 mb-2.5 text-sm font-semibold uppercase tracking-[0.08em] text-forest">Chytrý vyhledávač</p>
        <h1 id="s-h" className="m-0 mb-3 font-display text-[clamp(36px,5vw,60px)] font-bold leading-[1.02] tracking-[-0.03em]">
          Popiš výlet, my najdeme kam.
        </h1>
        <p className="mx-auto m-0 max-w-[620px] text-lg leading-normal text-muted">
          Piš normálně — termín, rozpočet, odkud letíš a na co máš chuť. Zbytek si domyslíme a ukážeme, jak jsme tomu rozuměli.
        </p>
      </section>

      <section className="mx-auto mt-7 max-w-[920px]">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            newQuery(query);
          }}
          className="rounded-[26px] border border-sand-deep bg-white px-[22px] pb-4 pt-[22px] shadow-panel"
        >
          <label htmlFor="q" className="flex items-center gap-2 text-sm font-semibold text-forest">
            <SparkleIcon />
            Tvoje představa
          </label>
          <textarea
            id="q"
            rows={2}
            value={query}
            placeholder="Např. „Kamkoli k moři v lednu na týden, odlet Praha nebo Vídeň“"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                newQuery(query);
              }
            }}
            className="mt-2 block w-full resize-none border-0 bg-transparent text-[clamp(19px,2.2vw,24px)] font-medium leading-[1.4] tracking-[-0.01em] text-ink outline-none placeholder:text-line-muted"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3.5">
            <span className="text-[13px] text-muted">Rozumíme češtině i zkratkám jako „PRG“ nebo „prodloužený víkend“.</span>
            <button type="submit" disabled={loading || !query.trim()} className="tw-btn inline-flex items-center gap-2.5 rounded-[14px] border-0 bg-forest px-[22px] py-[15px] text-base font-semibold text-white disabled:opacity-70">
              {loading ? "Hledáme…" : "Hledat výlety"}
              <ArrowRightIcon />
            </button>
          </div>
        </form>

        {chips.length > 0 && (
          <div className="mt-[18px] flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-semibold text-body">Rozumím tomu takto:</span>
            {chips.map((chip) => (
              <span key={chip.key} className="inline-flex items-center gap-1 rounded-full bg-forest-soft py-1 pl-3 pr-1 text-sm font-semibold text-forest-dark">
                <span className="font-medium text-forest-ink">{chip.kind}:</span> {chip.label}
                <button type="button" onClick={() => removeChip(chip.key)} aria-label={`Odebrat: ${chip.kind} ${chip.label}`} className="grid h-8 w-8 place-items-center rounded-full border-0 bg-transparent text-forest-dark">
                  <CloseIcon size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
        {showBudgetHint && request && (
          <p className="m-0 mt-3 flex flex-wrap items-center gap-2 text-sm text-body">
            „Do {formatCzk(request.maxBudget)}“ počítáme jako {request.budgetType === "total" ? "cenu celého výletu" : "cenu letenky"}.
            <button type="button" onClick={flipBudget} className="border-0 bg-transparent py-1.5 text-sm font-semibold text-forest underline underline-offset-[3px]">
              {request.budgetType === "total" ? "Myslel jsi jen letenku?" : "Myslel jsi celý výlet?"}
            </button>
          </p>
        )}
        {request?.unsupportedConstraints && request.unsupportedConstraints.length > 0 && (
          <p className="m-0 mt-2 text-sm text-sun-fg">Tohle zatím neumíme zohlednit: {request.unsupportedConstraints.join(", ")}.</p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm text-muted">Zkus třeba:</span>
          {EXAMPLES.map(([label, wish]) => (
            <button key={label} type="button" onClick={() => newQuery(wish)} className="min-h-10 rounded-full border border-line-strong bg-paper px-3.5 py-[9px] text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-white">
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-7 max-w-[920px]">
        <button
          type="button"
          onClick={() => setAdvOpen((open) => !open)}
          aria-expanded={advOpen}
          aria-controls="adv"
          className="inline-flex min-h-11 items-center gap-2.5 rounded-[14px] border border-line-strong bg-white px-4 py-3 text-[15px] font-semibold text-ink"
        >
          <SlidersIcon />
          Rozšířené filtry
          <span className="text-[13px] font-medium text-muted">{advCount > 0 ? `aktivní: ${advCount}` : "volitelné"}</span>
          <ChevronDownIcon size={16} className={`transition-transform ${advOpen ? "rotate-180" : ""}`} />
        </button>
        {advOpen && (
          <AdvancedFilters
            state={advanced}
            onChange={setAdvanced}
            defaultOrigins={preferences.defaultOrigins}
            onApply={applyAdvanced}
            onReset={() => {
              setAdvanced(EMPTY_ADVANCED);
              void search({ advanced: EMPTY_ADVANCED });
            }}
          />
        )}
      </section>

      <section ref={resultsRef} aria-labelledby="r-h" className="mt-14 scroll-mt-4">
        {comparison && <div className="mb-5 rounded-[18px] bg-forest-soft px-5 py-4 text-[15px] font-medium text-forest-dark">{comparisonText(comparison)}</div>}
        {error && <div className="mb-5 rounded-[18px] bg-danger-bg px-5 py-4 text-[15px] font-medium text-danger-fg">{error}</div>}

        {(response || loading) && (
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="r-h" aria-live="polite" className="m-0 font-display text-[32px] font-bold tracking-[-0.02em]">
                {loading ? "Hledáme výlety…" : resultTitle(view.main)}
              </h2>
              <p className="m-0 mt-1.5 text-[15px] text-muted">
                {loading
                  ? "Ptáme se zdrojů letenek a doplňujeme počasí. Obvykle to trvá 5–15 sekund."
                  : `Skutečné ceny ze zdrojů · ceny za osobu, celý výlet včetně ubytování a dopravy${view.clientFilterNote ? ` · ${view.clientFilterNote}` : ""}`}
              </p>
            </div>
            <label className="flex items-center gap-2.5 text-sm font-semibold text-muted">
              Seřadit
              <select value={sort} onChange={(event) => setSort(event.target.value as ResultSort)} className="min-h-11 rounded-xl border border-line-strong bg-white px-3 py-[11px] text-[15px] font-medium text-ink">
                <option value="match">Nejlépe odpovídá</option>
                <option value="price">Nejlevnější letenka</option>
                <option value="total">Nejlevnější výlet</option>
                <option value="temp">Nejtepleji</option>
              </select>
            </label>
          </div>
        )}

        {loading && <SkeletonGrid />}

        {!loading && response && (
          <>
            <SerpApiNotice response={response} onLiveSearch={() => void search({ refresh: true })} />
            <ProviderNotice response={response} onRetry={() => lastInput && void run(lastInput)} retrying={retrying} />
            {view.main.length > 0 ? (
              <ResultsGrid offers={view.main} photos={photos} now={searchedAt} notes={view.cardNotes} />
            ) : (
              <EmptyResults response={response} alternative={view.cheapestAlternative} onFlip={showBudgetHint ? flipBudget : undefined} onSave={saveSearch} saved={savedState === "saved"} />
            )}
            <AlternativesSection
              title="Blízké alternativy"
              subtitle={response.relaxationMessages.join(" ") || "Nesplňují všechny podmínky, ale jsou blízko."}
              offers={view.relaxed}
              photos={photos}
              now={searchedAt}
              notes={view.cardNotes}
            />
            <AlternativesSection title="Levné, ale jiný typ destinace" subtitle="Odpovídají termínu, rozpočtu a letišti, jen ne typu destinace." offers={view.offTopic} photos={photos} now={searchedAt} />
            <ManualAirlineLinks results={response.searchOnlyResults} />

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-line bg-white px-6 py-5">
              <p className="m-0 text-[15px]">
                <b>Nic ti nesedí?</b> <span className="text-muted">Nech hledání hlídat — upozorníme tě v Hlídači, až se v katalogu objeví výlet, který sedí. Nebo si ho ulož a spusť později znovu.</span>
              </p>
              <div className="flex flex-wrap gap-2.5">
                <WatchSearchButton key={searchedAt} request={response.parsedRequest} totalMaxCzk={advanced.totalMax ?? undefined} />
                {savedState === "saved" ? (
                  <Link href={ROUTES.watchlist} className="rounded-xl bg-forest px-[18px] py-[13px] font-semibold text-white no-underline hover:text-white">
                    Uloženo · otevřít Hlídač
                  </Link>
                ) : (
                  <button type="button" onClick={saveSearch} className="rounded-xl border-0 bg-ink px-[18px] py-[13px] font-semibold text-white">
                    Uložit hledání
                  </button>
                )}
              </div>
            </div>

            <details className="mt-8 rounded-[20px] border border-line bg-paper px-5">
              <summary className="flex items-center justify-between gap-3 py-4 text-sm font-semibold text-muted">
                Technické detaily vyhledávání (zdroje, diagnostika, ruční ověření)
                <ChevronDownIcon size={16} />
              </summary>
              <div className="pb-5">
                <TripResults data={response} onRetryRyanair={() => lastInput && void run(lastInput)} ryanairRetrying={retrying} />
              </div>
            </details>
          </>
        )}

        {!loading && !response && !error && (
          <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-14 text-center text-muted">Napiš, kam a kdy chceš letět, a klikni na „Hledat výlety“.</div>
        )}
      </section>
    </main>
  );
}

function EmptyResults({ response, alternative, onFlip, onSave, saved }: { response: SearchResponse; alternative?: CatalogueOffer; onFlip?: () => void; onSave: () => void; saved: boolean }) {
  const copy = emptyStateCopy(response, alternative);
  const isTotal = response.parsedRequest.budgetType === "total";
  return (
    <div className="rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-14 text-center">
      <p className="m-0 mb-2 font-display text-2xl font-bold">{copy.title}</p>
      <p className="mx-auto m-0 mb-5 max-w-2xl text-muted">{copy.text}</p>
      <div className="flex flex-wrap justify-center gap-2.5">
        {onFlip && response.parsedRequest.maxBudget !== undefined && (
          <button type="button" onClick={onFlip} className="rounded-[14px] border-0 bg-forest px-5 py-3.5 text-[15px] font-semibold text-white">
            {isTotal ? `Počítat ${formatCzk(response.parsedRequest.maxBudget)} jen za letenku` : `Počítat ${formatCzk(response.parsedRequest.maxBudget)} za celý výlet`}
          </button>
        )}
        {saved ? (
          <Link href={ROUTES.watchlist} className="rounded-[14px] border-[1.5px] border-ink bg-white px-5 py-[13px] font-semibold text-ink no-underline">
            Uloženo · otevřít Hlídač
          </Link>
        ) : (
          <button type="button" onClick={onSave} className="rounded-[14px] border-[1.5px] border-ink bg-white px-5 py-[13px] font-semibold text-ink">
            Uložit hledání
          </button>
        )}
      </div>
    </div>
  );
}

function buildView(response: SearchResponse | null, advanced: AdvancedState, sort: ResultSort, now: Date) {
  if (!response) return { main: [], relaxed: [], offTopic: [], clientFilterNote: "", cheapestAlternative: undefined };
  const [fromHour, toHour] = TIME_WINDOWS[advanced.departTime];
  const notes: string[] = [];
  if (advanced.totalMax !== null) notes.push(`celý výlet do ${formatCzk(advanced.totalMax)}`);
  if (advanced.departTime !== "any") notes.push(`odlet ${{ morning: "ráno", day: "přes den", evening: "večer", any: "" }[advanced.departTime]}`);

  const clientFilter = (offer: CatalogueOffer) => {
    if (advanced.totalMax !== null && (offer.totalTripEstimateCzk ?? Infinity) > advanced.totalMax) return false;
    const hour = hourOf(offer.flight.departureTime);
    return hour >= fromHour && hour < toHour;
  };
  const sorter = (list: CatalogueOffer[]) => {
    const copy = [...list];
    if (sort === "price") copy.sort((a, b) => a.priceCzk - b.priceCzk);
    if (sort === "total") copy.sort((a, b) => (a.totalTripEstimateCzk ?? Infinity) - (b.totalTripEstimateCzk ?? Infinity));
    if (sort === "temp") copy.sort((a, b) => (b.weather?.maxTempC ?? -Infinity) - (a.weather?.maxTempC ?? -Infinity));
    return copy;
  };

  const main = sorter(toOffers(response.results, now).filter(clientFilter));
  const mainIds = new Set(main.map((o) => o.id));
  const relaxed = sorter(toOffers(response.relaxedResults, now).filter((o) => !mainIds.has(o.id)));
  const offTopic = sorter(toOffers(response.offTopicResults, now).filter((o) => !mainIds.has(o.id)));
  const pool = [...relaxed, ...offTopic];
  const cheapestAlternative = pool.sort((a, b) => (response.parsedRequest.budgetType === "total" ? (a.totalTripEstimateCzk ?? Infinity) - (b.totalTripEstimateCzk ?? Infinity) : a.priceCzk - b.priceCzk))[0];
  const cardNotes = cardNotesById([...response.results, ...response.relaxedResults]);
  return { main, relaxed, offTopic, cardNotes, clientFilterNote: notes.length > 0 ? `filtr ve výsledcích: ${notes.join(", ")}` : "", cheapestAlternative };
}
