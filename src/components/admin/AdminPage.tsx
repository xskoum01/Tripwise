"use client";

import { useEffect, useState } from "react";
import type { CatalogueSnapshot } from "@/lib/discovery/queries";
import { formatRelative, pluralCz } from "@/lib/format/czech";
import type { ProviderStatus } from "@/lib/search/types";
import { RefreshCatalogueButton } from "@/components/discovery/RefreshCatalogueButton";
import { SerpApiCard } from "@/components/settings/SerpApiCard";
import { Card } from "@/components/settings/Card";
import { TravelpayoutsSupplementCard } from "./TravelpayoutsSupplementCard";

const PROVIDER_LABELS: Record<string, string> = {
  "serpapi-explore": "Google Travel Explore (SerpApi) — flexibilní hledání a objevování",
  "serpapi-flights": "Google Flights (SerpApi) — konkrétní lety a zpáteční spoje",
  "ryanair-unofficial": "Ryanair (neoficiální ceník, osobní použití)",
  travelpayouts: "Travelpayouts / Aviasales — orientační ceny více aerolinek",
  ignav: "Ignav — živé ceny konkrétních letů a cenový kalendář (záložní zdroj)",
  "ryanair-deeplink": "Ryanair — odkazy na vyhledávání",
  kiwi: "Kiwi.com / Tequila API",
  "skyscanner-live": "Skyscanner — živé ceny",
  "skyscanner-indicative": "Skyscanner — orientační ceny",
  duffel: "Duffel",
  "open-meteo": "Open-Meteo — počasí",
  mock: "Ukázková data (vypnuto = správně)",
  "airline-search-link": "Odkazy na weby aerolinek (bez ceny)",
};

/** Operator tools moved out of the user settings: catalogue scans, SerpApi credits, provider status. */
export function AdminPage() {
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueSnapshot | null>(null);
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

  return (
    <main className="mx-auto max-w-[920px] px-4 pb-24 pt-8 sm:px-6">
      <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Administrace</h1>
      <p className="m-0 mb-8 mt-2 text-[17px] text-muted">Technický přehled pro provoz. Dostupné jen ve vývojovém režimu.</p>

      <div className="flex flex-col gap-5">
        <Card title="Katalog objevených výletů" description="Katalog se plní skutečnými nabídkami z ručního objevování a z hledání. Při běžné návštěvě homepage se žádné zdroje neprohledávají.">
          {catalogue ? (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-[15px]">
                Aktivních nabídek: <b>{catalogue.offers.length}</b> · poslední objevování:{" "}
                <b>
                  {catalogue.lastScan
                    ? `${formatRelative(catalogue.lastScan.finishedAt, now)} (${catalogue.lastScan.status === "ok" ? "úspěšně" : catalogue.lastScan.status === "partial" ? "částečně" : "neúspěšně"})`
                    : "zatím neproběhlo"}
                </b>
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

        <Card
          id="travelpayouts"
          title="Doplnění z Travelpayouts (Aviasales)"
          description="Doplňkový zdroj zdarma: orientační ceny z mezipaměti Aviasales pro destinace, které Google Explore nevrací. Ceny jsou staré až několik dní a nikdy nenahrazují ceny z jiných zdrojů."
        >
          <TravelpayoutsSupplementCard />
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
        </Card>
      </div>
    </main>
  );
}
