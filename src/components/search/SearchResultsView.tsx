"use client";

import Link from "next/link";
import type { PhotoMap } from "@/lib/destinations/photos";
import { groupByDestination } from "@/lib/discovery/browse";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, pluralCz } from "@/lib/format/czech";
import type { ItineraryOption, SearchResponse } from "@/lib/search/types";
import { DestinationCard } from "@/components/trips/DestinationCard";
import { ExternalIcon, RefreshIcon } from "@/components/ui/icons";
import { ROUTES } from "@/lib/routes";

export type ResultSort = "match" | "price" | "total" | "temp";

type CardNotes = Record<string, string[]>;

function Grid({ offers, photos, now, notes }: { offers: CatalogueOffer[]; photos: PhotoMap; now: string; notes?: CardNotes }) {
  return (
    <div className="grid items-start gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
      {groupByDestination(offers, { priceFirst: true }).map((group) => (
        <div key={group.key} className="min-w-0">
          <DestinationCard offer={group.primary} otherDates={group.others} photo={photos[group.primary.destinationCode]} now={now} notes={notes?.[group.primary.id]} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonGrid() {
  return (
    <div aria-hidden="true" className="grid gap-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))" }}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-[440px] animate-pulse rounded-[22px] bg-sand-deep" />
      ))}
    </div>
  );
}

/** How the paid provider was used for this search (catalogue reuse, credits, exhausted budget). */
export function SerpApiNotice({ response, onLiveSearch }: { response: SearchResponse; onLiveSearch: () => void }) {
  const d = response.serpapiDiagnostics;
  if (!d) return null;
  if (d.servedFromCatalogue) {
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-forest-soft px-5 py-4 text-[15px] text-forest-dark">
        <p className="m-0">
          <b>Výsledky z katalogu Tripwise</b> — {d.catalogueMatches} {pluralCz(d.catalogueMatches, "nedávno ověřená nabídka odpovídá", "nedávno ověřené nabídky odpovídají", "nedávno ověřených nabídek odpovídá")} zadání, takže jsme nespotřebovali žádný kredit.
        </p>
        <button type="button" onClick={onLiveSearch} className="rounded-xl border border-forest/30 bg-white px-3.5 py-2.5 text-sm font-semibold text-forest-dark">
          Hledat naživo (Google)
        </button>
      </div>
    );
  }
  if (d.blockedReason) {
    return (
      <div className="mb-6 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] text-sun-fg">
        <b>Placené vyhledávání teď neběží:</b> {d.blockedReason} {d.fallbackUsed ? "Zobrazujeme výsledky ze záložních zdrojů a katalogu." : ""}
      </div>
    );
  }
  return (
    <p className="m-0 mb-4 text-[13px] text-muted">
      Zdroj: {d.provider === "serpapi-flights" ? "Google Flights" : "Google Travel Explore"} přes SerpApi · {d.creditsUsed > 0 ? `${d.creditsUsed} kredit(y)` : "bez kreditu (mezipaměť)"}
      {d.cacheHits > 0 ? ` · ${d.cacheHits}× z mezipaměti` : ""}
      {d.fallbackUsed ? " · doplněno záložními zdroji" : ""}
    </p>
  );
}

/** Provider problems shown in the main UI (details stay in diagnostics). */
export function ProviderNotice({ response, onRetry, retrying }: { response: SearchResponse; onRetry: () => void; retrying: boolean }) {
  const ryanair = response.providerRunStatuses.find((run) => run.provider === "ryanair-unofficial");
  const failing = response.providerRunStatuses.filter((run) => run.status === "timeout" || run.status === "error");

  if (response.noActiveFlightProviders) {
    return (
      <div className="mb-6 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] text-sun-fg">
        <b>Není zapnutý žádný zdroj s cenami letenek.</b> Vyhledávač proto umí jen předvyplnit odkazy na aerolinky. Přehled zdrojů najdeš na stránce{" "}
        <Link href={`${ROUTES.about}#zdroje`} className="font-semibold text-sun-fg underline">
          O aplikaci
        </Link>
        .
      </div>
    );
  }
  if (failing.length === 0) return null;
  const ryanairFailed = ryanair && (ryanair.status === "timeout" || ryanair.status === "error");

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] text-sun-fg">
      <p className="m-0">
        <b>{ryanairFailed ? (ryanair.status === "timeout" ? "Ryanair nestihl odpovědět." : "Ryanair vrátil chybu.") : "Některý zdroj neodpověděl."}</b> Zobrazujeme to, co se podařilo
        najít — výsledky mohou být neúplné.
      </p>
      <button type="button" onClick={onRetry} disabled={retrying} className="inline-flex items-center gap-2 rounded-xl border border-sun-fg/40 bg-white px-3.5 py-2.5 text-sm font-semibold text-sun-fg disabled:opacity-60">
        <RefreshIcon size={16} className={retrying ? "animate-spin" : undefined} />
        {retrying ? "Zkoušíme znovu…" : "Zkusit znovu"}
      </button>
    </div>
  );
}

export function AlternativesSection({ title, subtitle, offers, photos, now, notes }: { title: string; subtitle: string; offers: CatalogueOffer[]; photos: PhotoMap; now: string; notes?: CardNotes }) {
  if (offers.length === 0) return null;
  return (
    <section className="mt-14">
      <h3 className="m-0 font-display text-2xl font-bold tracking-[-0.01em]">{title}</h3>
      <p className="m-0 mb-5 mt-1.5 text-[15px] text-muted">{subtitle}</p>
      <Grid offers={offers} photos={photos} now={now} notes={notes} />
    </section>
  );
}

/** Search-only airline links: no price, just pre-filled searches for manual checking. */
export function ManualAirlineLinks({ results }: { results: ItineraryOption[] }) {
  const unique = new Map<string, ItineraryOption>();
  for (const trip of results) if (!unique.has(trip.airline)) unique.set(trip.airline, trip);
  const links = [...unique.values()].slice(0, 8);
  if (links.length === 0) return null;
  return (
    <section className="mt-10 rounded-[20px] border border-line bg-white px-6 py-5">
      <h3 className="m-0 text-base font-bold">Další aerolinky k ručnímu ověření</h3>
      <p className="m-0 mb-3 mt-1 text-sm text-muted">Bez ceny — jen předvyplněné vyhledávání u aerolinek, které na podobných trasách létají.</p>
      <div className="flex flex-wrap gap-2">
        {links.map((trip) => (
          <a
            key={trip.id}
            href={trip.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-paper px-3.5 py-2 text-sm font-semibold text-ink no-underline hover:border-ink"
          >
            {trip.airline} · {trip.origin} → {trip.destinationAirportCode}
            <ExternalIcon size={14} />
          </a>
        ))}
      </div>
    </section>
  );
}

export function ResultsGrid({ offers, photos, now, notes }: { offers: CatalogueOffer[]; photos: PhotoMap; now: string; notes?: CardNotes }) {
  return <Grid offers={offers} photos={photos} now={now} notes={notes} />;
}

export function resultTitle(offers: CatalogueOffer[]): string {
  const count = offers.length;
  if (count === 0) return "Nic jsme nenašli";
  const destinations = groupByDestination(offers, { priceFirst: true }).length;
  if (destinations === count) return `Našli jsme ${count} ${pluralCz(count, "výlet", "výlety", "výletů")}`;
  return `Našli jsme ${count} ${pluralCz(count, "termín", "termíny", "termínů")} do ${destinations} ${pluralCz(destinations, "destinace", "destinací", "destinací")}`;
}

export function emptyStateCopy(response: SearchResponse, cheapestAlternative?: CatalogueOffer): { title: string; text: string } {
  const req = response.parsedRequest;
  const budget = req.maxBudget !== undefined ? ` do ${formatCzk(req.maxBudget)}` : "";
  const what = req.budgetType === "total" ? "Celý výlet" : "Výlet";
  const title = `${what}${budget} jsme pro zadané podmínky nenašli`;
  if (cheapestAlternative) {
    const value = req.budgetType === "total" ? cheapestAlternative.totalTripEstimateCzk : cheapestAlternative.priceCzk;
    if (req.maxBudget !== undefined && value !== undefined && value <= req.maxBudget) {
      return {
        title,
        text: `Levné lety v tomhle termínu existují (třeba ${cheapestAlternative.city} za ${formatCzk(value)}), jen nesplňují všechny podmínky — typ destinace, počasí nebo délku pobytu. Podívej se na alternativy níže, nebo odeber některou podmínku nahoře.`,
      };
    }
    return {
      title,
      text: `Nejbližší alternativa (${cheapestAlternative.city}) vychází zhruba na ${formatCzk(value)}${req.budgetType === "total" ? " za celý výlet" : " za letenku"}. Uvolni podmínky, nebo si hledání ulož a spusť ho později znovu.`,
    };
  }
  return { title, text: "Zkus jiný termín, víc letišť nebo vyšší rozpočet. Hledání si můžeš uložit a později spustit znovu." };
}
