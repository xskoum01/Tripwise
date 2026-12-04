"use client";

import Link from "next/link";
import { useState } from "react";
import { favouritesStore } from "@/lib/favourites/favourites";
import { pluralCz } from "@/lib/format/czech";
import { ACCOMMODATION_OPTIONS, BAGGAGE_OPTIONS, DEFAULT_PREFERENCES, ORIGIN_OPTIONS, usePreferences } from "@/lib/preferences/preferences";
import { deleteSavedSearch, listSavedSearches } from "@/lib/savedSearches/storage";
import { ROUTES } from "@/lib/routes";
import { Card } from "./Card";
import { ChoiceButton, SwitchRow } from "./controls";

const DANGER_BUTTON = "rounded-xl border border-line-strong bg-white px-4 py-3 text-sm font-semibold text-ink hover:border-danger-line hover:text-danger-fg";

/**
 * Consumer travel preferences. Everything here is a default for the
 * intelligent search and trip planning; the shared discovery catalogue never
 * reads it. Technical tools live on /admin (development only).
 */
export function SettingsPage() {
  const { preferences, update, reset } = usePreferences();
  const [status, setStatus] = useState<string | null>(null);

  const toggleOrigin = (code: (typeof ORIGIN_OPTIONS)[number]["code"]) => {
    const has = preferences.defaultOrigins.includes(code);
    const next = has ? preferences.defaultOrigins.filter((c) => c !== code) : [...preferences.defaultOrigins, code];
    update({ defaultOrigins: next.length > 0 ? next : DEFAULT_PREFERENCES.defaultOrigins });
  };

  const confirmThen = (question: string, action: () => void, done: string) => {
    if (!window.confirm(question)) return;
    action();
    setStatus(done);
  };

  return (
    <main className="mx-auto max-w-[920px] px-4 pb-24 pt-8 sm:px-6">
      <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">Nastavení</h1>
      <p className="m-0 mb-8 mt-2 text-[17px] text-muted">
        Výchozí hodnoty pro hledání a plánování výletu. Ukládají se automaticky, jen v tomto prohlížeči. Co zadáš přímo v hledání, má vždy přednost.
      </p>

      <div className="flex flex-col gap-5">
        <Card id="odkud" title="Odkud létám" description="Letiště, ze kterých hledáme, když v popisu výletu žádné neuvedeš. Nabídky na úvodní stránce zůstávají pro všechny stejné.">
          <div role="group" aria-label="Výchozí letiště odletu" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ORIGIN_OPTIONS.map((option) => (
              <ChoiceButton key={option.code} pressed={preferences.defaultOrigins.includes(option.code)} onClick={() => toggleOrigin(option.code)}>
                {option.label} <span className="font-medium text-muted">({option.code})</span>
              </ChoiceButton>
            ))}
          </div>
        </Card>

        <Card id="preference" title="Cestovní preference" description="Preference výsledky jen řadí a předvyplňují. Nic neskrývají, pokud to sám v hledání nezapneš.">
          <div className="flex flex-col divide-y divide-line-soft">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div>
                <div className="font-semibold">Počet cestujících</div>
                <div className="text-sm text-muted">Pro hledání, odhad nákladů a odkazy na aerolinky a Booking.com.</div>
              </div>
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
            </div>

            <SwitchRow
              id="pref-direct"
              checked={preferences.preferDirect}
              onChange={(preferDirect) => update({ preferDirect })}
              label="Preferovat přímé lety"
              hint="Ve vyhledávači předem zapne filtr „Jen přímé lety“. U konkrétního hledání ho můžeš vypnout."
            />
            <SwitchRow
              id="pref-early"
              checked={preferences.avoidEarlyFlights}
              onChange={(avoidEarlyFlights) => update({ avoidEarlyFlights })}
              label="Vyhnout se brzkým ranním odletům"
              hint="Odlety před 7:00 řadíme níž. Z výsledků nezmizí."
            />

            <fieldset className="m-0 border-0 p-0 pt-4">
              <legend className="p-0 font-semibold">Zavazadlo</legend>
              <p className="m-0 mb-3 text-sm text-muted">Lety bez zvoleného zavazadla v ceně řadíme níž a upozorníme na ně.</p>
              <div role="radiogroup" aria-label="Výchozí zavazadlo" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {BAGGAGE_OPTIONS.map((option) => (
                  <ChoiceButton key={option.id} role="radio" pressed={preferences.baggage === option.id} onClick={() => update({ baggage: option.id })}>
                    {option.label}
                    <span className="block text-sm font-medium text-muted">{option.hint}</span>
                  </ChoiceButton>
                ))}
              </div>
            </fieldset>
          </div>
        </Card>

        <Card id="ubytovani" title="Ubytování" description="Výchozí styl ubytování v detailu výletu, v odhadu celkové ceny a v odkazu na Booking.com. U výletu ho můžeš změnit.">
          <div role="radiogroup" aria-label="Výchozí styl ubytování" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {ACCOMMODATION_OPTIONS.map((option) => (
              <ChoiceButton key={option.id} role="radio" pressed={preferences.accommodation === option.id} onClick={() => update({ accommodation: option.id })}>
                {option.label}
                <span className="block text-sm font-medium text-muted">{option.hint}</span>
              </ChoiceButton>
            ))}
          </div>
        </Card>

        <Card id="data" title="Správa dat" description="Oblíbené výlety, uložená hledání i preference jsou uložené jen v tomto prohlížeči.">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={DANGER_BUTTON}
              onClick={() => confirmThen("Opravdu smazat všechny oblíbené výlety? Akci nelze vrátit.", () => favouritesStore.set({ version: 1, items: [] }), "Oblíbené výlety byly smazány.")}
            >
              Smazat oblíbené výlety
            </button>
            <button
              type="button"
              className={DANGER_BUTTON}
              onClick={() =>
                confirmThen(
                  "Opravdu smazat všechna uložená hledání včetně historie cen? Akci nelze vrátit.",
                  () => listSavedSearches().forEach((search) => deleteSavedSearch(search.id)),
                  "Uložená hledání byla smazána.",
                )
              }
            >
              Smazat uložená hledání
            </button>
            <button type="button" className={DANGER_BUTTON} onClick={() => confirmThen("Vrátit všechny cestovní preference na výchozí hodnoty?", reset, "Preference jsou zpět na výchozích hodnotách.")}>
              Obnovit výchozí preference
            </button>
          </div>
          {status && (
            <p role="status" className="m-0 mt-3 text-sm font-semibold text-forest">
              {status}
            </p>
          )}
        </Card>
      </div>

      <p className="m-0 mt-8 text-sm text-muted">
        Odkud bereme ceny, fotografie a počasí, najdeš na stránce{" "}
        <Link href={ROUTES.about} className="font-semibold text-forest">
          O aplikaci
        </Link>
        .
      </p>
    </main>
  );
}
