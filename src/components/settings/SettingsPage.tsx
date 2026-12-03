"use client";

import { useEffect, useState } from "react";
import type { PhotoMap } from "@/lib/destinations/photos";
import { HERO_PHOTO } from "@/lib/destinations/photos";
import type { CatalogueSnapshot } from "@/lib/discovery/queries";
import { favouritesStore } from "@/lib/favourites/favourites";
import { formatRelative, pluralCz } from "@/lib/format/czech";
import { DEFAULT_PREFERENCES, ORIGIN_OPTIONS, usePreferences } from "@/lib/preferences/preferences";
import { deleteSavedSearch, listSavedSearches } from "@/lib/savedSearches/storage";
import type { ProviderStatus } from "@/lib/search/types";
import { RefreshCatalogueButton } from "@/components/discovery/RefreshCatalogueButton";
import { SerpApiCard } from "./SerpApiCard";

const PROVIDER_LABELS: Record<string, string> = {
  "serpapi-explore": "Google Travel Explore (SerpApi) — flexibilní hledání a objevování",
  "serpapi-flights": "Google Flights (SerpApi) — konkrétní lety a zpáteční spoje",
  "ryanair-unofficial": "Ryanair (neoficiální ceník, osobní použití)",
  travelpayouts: "Travelpayouts / Aviasales — orientační ceny více aerolinek",
  "ryanair-deeplink": "Ryanair — odkazy na vyhledávání",
  kiwi: "Kiwi.com / Tequila API",
  "skyscanner-live": "Skyscanner — živé ceny",
  "skyscanner-indicative": "Skyscanner — orientační ceny",
  duffel: "Duffel",
  "open-meteo": "Open-Meteo — počasí",
  mock: "Ukázková data (vypnuto = správně)",
  "airline-search-link": "Odkazy na weby aerolinek (bez ceny)",
};

function Card({ id, title, description, children }: { id?: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-3xl border border-line bg-white p-6 sm:p-7">
      <h2 className="m-0 font-display text-2xl font-bold tracking-[-0.01em]">{title}</h2>
      {description && <p className="m-0 mb-5 mt-1.5 text-[15px] text-muted">{description}</p>}
      {children}
    </section>
  );
}

export function SettingsPage() {
  const { preferences, update } = usePreferences();
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueSnapshot | null>(null);
  const [cleared, setCleared] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    fetch("/api/providers/status")
      .then((res) => res.json())
      .then((body: ProviderStatus[] | { providers: ProviderStatus[] }) => setProviders(Array.isArray(body) ? body : body.providers))
      .catch(() => setProviders([]));
    fetch("/api/discovery")
      .then((res) => res.json())
      .then((body: CatalogueSnapshot) => setCatalogue(body))
      .catch(() => undefined);
  }, []);

  const toggleOrigin = (code: (typeof ORIGIN_OPTIONS)[number]["code"]) => {
    const has = preferences.defaultOrigins.includes(code);
    const next = has ? preferences.defaultOrigins.filter((c) => c !== code) : [...preferences.defaultOrigins, code];
    update({ defaultOrigins: next.length > 0 ? next : DEFAULT_PREFERENCES.defaultOrigins });
  };

  const wikimediaPhotos = Object.entries((catalogue?.photos ?? {}) as PhotoMap).filter(([, photo]) => photo.kind === "wikimedia");

  return (
    <main className="mx-auto max-w-[920px] px-4 pb-24 pt-8 sm:px-6">
      <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Nastavení</h1>
      <p className="m-0 mb-8 mt-2 text-[17px] text-muted">Předvolby se ukládají jen v tomto prohlížeči. Tripwise nemá účty ani nic neprodává.</p>

      <div className="flex flex-col gap-5">
        <Card title="Výchozí letiště odletu" description="Použijí se ve vyhledávači, když v popisu výletu letiště neuvedeš.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ORIGIN_OPTIONS.map((option) => {
              const on = preferences.defaultOrigins.includes(option.code);
              return (
                <button
                  key={option.code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleOrigin(option.code)}
                  className={`min-h-12 rounded-2xl border px-4 py-3 text-left text-[15px] font-semibold ${on ? "border-forest bg-forest-soft text-forest-dark" : "border-line-strong bg-white text-ink"}`}
                >
                  {option.label} <span className="font-medium text-muted">({option.code})</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="Počet cestujících" description="Výchozí počet osob pro odhad nákladů, odkazy na aerolinky a vyhledávání ubytování na Booking.com.">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Ubrat cestujícího" disabled={preferences.adults <= 1} onClick={() => update({ adults: Math.max(1, preferences.adults - 1) })} className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold disabled:opacity-40">
              −
            </button>
            <span aria-live="polite" className="min-w-24 text-center text-lg font-bold">
              {preferences.adults} {pluralCz(preferences.adults, "dospělý", "dospělí", "dospělých")}
            </span>
            <button type="button" aria-label="Přidat cestujícího" disabled={preferences.adults >= 8} onClick={() => update({ adults: Math.min(8, preferences.adults + 1) })} className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold disabled:opacity-40">
              +
            </button>
          </div>
        </Card>

        <Card title="Katalog objevených výletů" description="Katalog se plní skutečnými nabídkami z ručního objevování a z tvých hledání. Při běžné návštěvě homepage se žádné zdroje neprohledávají.">
          {catalogue ? (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-[15px]">
                Aktivních nabídek: <b>{catalogue.offers.length}</b> · poslední objevování:{" "}
                <b>{catalogue.lastScan ? `${formatRelative(catalogue.lastScan.finishedAt, now)} (${catalogue.lastScan.status === "ok" ? "úspěšně" : catalogue.lastScan.status === "partial" ? "částečně" : "neúspěšně"})` : "zatím neproběhlo"}</b>
              </p>
              {catalogue.lastScan && (
                <details className="rounded-2xl border border-line bg-paper px-4">
                  <summary className="py-3 text-sm font-semibold">Průběh posledního objevování ({catalogue.lastScan.profiles.length} hledání)</summary>
                  <ul className="m-0 mb-3 flex list-none flex-col gap-1 p-0 text-sm text-body">
                    {catalogue.lastScan.profiles.map((profile) => (
                      <li key={profile.profileId}>
                        {profile.status === "ok" ? "✓" : profile.status === "partial" ? "◐" : "✕"} {profile.label} — {profile.realOffers} {pluralCz(profile.realOffers, "nabídka", "nabídky", "nabídek")}
                        {profile.message ? ` (${profile.message})` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <RefreshCatalogueButton allowed={catalogue.scanAvailability.allowed} disabledReason={catalogue.scanAvailability.reason} running={catalogue.scanRunning} />
            </div>
          ) : (
            <p className="m-0 text-muted">Načítáme…</p>
          )}
        </Card>

        <Card id="serpapi" title="Google Flights přes SerpApi" description="Hlavní zdroj cen letenek. Každé hledání, které není v mezipaměti, spotřebuje kredit z měsíční kvóty.">
          <SerpApiCard />
        </Card>

        <Card id="zdroje" title="Zdroje dat" description="Které zdroje cen a doplňkových údajů jsou na serveru zapnuté. Klíče k API zůstávají jen na serveru.">
          {providers ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {providers.map((provider) => (
                <li key={provider.name} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-line-soft px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{PROVIDER_LABELS[provider.name] ?? provider.name}</div>
                    {provider.message && <div className="text-sm text-muted">{provider.message}</div>}
                  </div>
                  <span className={`flex-none rounded-full px-2.5 py-1 text-xs font-bold ${provider.enabled ? "bg-forest-soft text-forest-dark" : "bg-sand text-body"}`}>{provider.enabled ? "zapnuto" : "vypnuto"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-muted">Načítáme…</p>
          )}

          <h3 className="m-0 mb-2 mt-7 text-base font-bold">Fotografie a licence</h3>
          <ul className="m-0 flex flex-col gap-1.5 pl-5 text-sm leading-relaxed text-body">
            <li>
              Fotografie Lisabonu, Sevilly, Říma, Santorini a Vernazzy ({HERO_PHOTO.alt.toLowerCase()}) pocházejí ze schváleného návrhu Tripwise. Původ a licenci je před veřejným
              nasazením potřeba ověřit (viz docs/ASSETS.md).
            </li>
            <li>Ostatní fotografie destinací jsou z Wikimedia Commons; autora a licenci uvádíme u každé fotky:</li>
          </ul>
          {wikimediaPhotos.length > 0 && (
            <ul className="m-0 mt-2 flex flex-col gap-1 pl-10 text-sm text-body">
              {wikimediaPhotos.map(([code, photo]) => (
                <li key={code}>
                  {photo.alt}:{" "}
                  <a href={photo.credit?.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-forest">
                    {photo.credit?.author} · {photo.credit?.license}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 mt-3 text-sm text-muted">Písma Bricolage Grotesque a Inter jsou pod licencí SIL Open Font License 1.1. Počasí: Open-Meteo (CC BY 4.0).</p>
        </Card>

        <Card title="Data v tomto prohlížeči" description="Oblíbené výlety a uložená hledání jsou uložené jen lokálně v prohlížeči.">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("Opravdu smazat všechny oblíbené výlety? Akci nelze vrátit.")) return;
                favouritesStore.set({ version: 1, items: [] });
                setCleared("Oblíbené výlety byly smazány.");
              }}
              className="rounded-xl border border-line-strong bg-white px-4 py-3 text-sm font-semibold text-ink hover:border-danger-line hover:text-danger-fg"
            >
              Smazat oblíbené výlety
            </button>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("Opravdu smazat všechna uložená hledání včetně historie cen? Akci nelze vrátit.")) return;
                listSavedSearches().forEach((search) => deleteSavedSearch(search.id));
                setCleared("Uložená hledání byla smazána.");
              }}
              className="rounded-xl border border-line-strong bg-white px-4 py-3 text-sm font-semibold text-ink hover:border-danger-line hover:text-danger-fg"
            >
              Smazat uložená hledání
            </button>
          </div>
          {cleared && (
            <p role="status" className="m-0 mt-3 text-sm font-semibold text-forest">
              {cleared}
            </p>
          )}
        </Card>
      </div>
    </main>
  );
}
