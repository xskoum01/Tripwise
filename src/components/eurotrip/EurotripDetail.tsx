"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ACCOMMODATION_OPTIONS } from "@/lib/preferences/model";
import type { AccommodationPresetId } from "@/lib/accommodation/booking";
import type { PhotoMap } from "@/lib/destinations/photos";
import { stopsTitle } from "@/lib/eurotrip/itinerary";
import { stayBookingLink } from "@/lib/eurotrip/legLinks";
import { freshnessText, INDEPENDENT_TICKETS_NOTICE } from "@/lib/eurotrip/presentation";
import { useSavedEurotrips } from "@/lib/eurotrip/savedEurotrips";
import type { EurotripItinerary } from "@/lib/eurotrip/types";
import { formatCzk, formatDayShort, formatLongRange, nightsLabel, originGenitive, pluralCz } from "@/lib/format/czech";
import { usePreferences } from "@/lib/preferences/preferences";
import { ROUTES } from "@/lib/routes";
import { ArrowLeftIcon, ExternalIcon, HeartIcon, HomeIcon, InfoIcon, ShareIcon } from "@/components/ui/icons";
import { StopPhotos } from "./EurotripCard";
import { LegCard } from "./LegCard";
import { RouteTimeline } from "./RouteTimeline";
import { WatchEurotripButton } from "./WatchEurotripButton";

export function EurotripDetail({ itinerary, photos, now, expired, liveRefresh }: { itinerary: EurotripItinerary; photos: PhotoMap; now: string; expired: boolean; liveRefresh: boolean }) {
  const nowDate = useMemo(() => new Date(now), [now]);
  const { preferences } = usePreferences();
  const { isSaved, save, remove } = useSavedEurotrips();
  const [guestsOverride, setGuests] = useState<number | null>(null);
  const [presetOverride, setPreset] = useState<AccommodationPresetId | null>(null);
  const [shareState, setShareState] = useState<string | null>(null);
  const guests = guestsOverride ?? preferences.adults;
  const preset = presetOverride ?? preferences.accommodation;
  const saved = isSaved(itinerary.id);
  const m = itinerary.metrics;
  const title = stopsTitle(itinerary);
  const today = now.slice(0, 10);

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: `${title} · Tripwise`, url: window.location.href });
        return;
      }
      await navigator.clipboard.writeText(window.location.href);
      setShareState("Odkaz zkopírován");
      setTimeout(() => setShareState(null), 2200);
    } catch {
      setShareState(null);
    }
  }

  return (
    <main className="mx-auto max-w-site px-4 pb-20 pt-1 sm:px-6">
      <Link href={ROUTES.eurotrip} className="inline-flex items-center gap-2 pb-3.5 pt-2.5 text-[15px] font-semibold text-forest no-underline">
        <ArrowLeftIcon />
        Zpět na Eurotrip
      </Link>

      {expired && (
        <div role="status" className="mb-4 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] font-medium text-sun-fg">
          Tento Eurotrip už vypršel — ceny jsou ze starší kontroly nebo se blíží první odlet. Údaje níže jsou z poslední kontroly a nemusí platit.
        </div>
      )}

      <section className="relative flex min-h-[360px] items-end overflow-hidden rounded-[28px] bg-night sm:min-h-[460px]">
        <StopPhotos itinerary={itinerary} photos={photos} sizes="(max-width: 1328px) 50vw, 660px" priority />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(12,20,16,0.05) 35%, rgba(12,20,16,0.72) 100%)" }} />
        <div className="absolute right-[18px] top-[18px] z-[1] flex gap-2">
          <button
            type="button"
            onClick={() => (saved ? remove(itinerary.id) : save(itinerary))}
            aria-pressed={saved}
            className="tw-btn inline-flex min-h-11 items-center gap-2 rounded-full border-0 bg-white px-4 py-3 text-[15px] font-semibold text-ink"
          >
            <HeartIcon filled={saved} />
            {saved ? "Uloženo" : "Uložit"}
          </button>
          <WatchEurotripButton itinerary={itinerary} adults={guests} />
          <button type="button" onClick={share} aria-label="Sdílet Eurotrip" className="tw-btn grid h-11 w-11 place-items-center rounded-full border-0 bg-white text-ink">
            <ShareIcon />
          </button>
          {shareState && (
            <span role="status" className="absolute right-0 top-14 whitespace-nowrap rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white">
              {shareState}
            </span>
          )}
        </div>
        <div className="relative flex min-w-0 flex-col gap-3 p-[clamp(20px,4vw,48px)] pb-14 text-white">
          <span className="self-start rounded-full border border-white/40 bg-white/20 px-3 py-1.5 text-[13px] font-semibold backdrop-blur-sm">Eurotrip · {freshnessText(itinerary, nowDate)}</span>
          <h1 className="m-0 font-display text-[clamp(38px,6vw,80px)] font-bold leading-[0.98] tracking-[-0.035em]">{title}</h1>
          <p className="m-0 text-[clamp(15px,1.6vw,19px)] text-[#F1EFEA]">
            z {originGenitive(itinerary.origin)} · {formatLongRange(itinerary.startDate, itinerary.endDate)} · {nightsLabel(m.totalNights)} · {m.countries} {pluralCz(m.countries, "země", "země", "zemí")} · {m.flights}{" "}
            {pluralCz(m.flights, "let", "lety", "letů")}
          </p>
        </div>
      </section>

      <section aria-label="Cena" className="relative mx-0 -mt-9 flex flex-wrap items-center gap-x-7 gap-y-3 rounded-[22px] bg-white px-6 py-5 shadow-float sm:mx-[clamp(12px,3vw,40px)]">
        <div>
          <div className="text-[13px] font-semibold text-muted">Všechny letenky / os. · orientačně</div>
          <div className="font-display text-4xl font-bold leading-[1.1] tracking-[-0.02em]">{formatCzk(m.flightTotalCzk)}</div>
        </div>
        <div className="hidden h-12 w-px bg-line sm:block" />
        <div>
          <div className="text-[13px] font-semibold text-muted">Celý výlet / os. · odhad</div>
          <div className="font-display text-[28px] font-bold leading-[1.2] text-forest">≈ {formatCzk(m.estimatedTotalCzk)}</div>
        </div>
      </section>

      <p className="m-0 mt-6 flex items-start gap-2.5 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] text-sun-fg">
        <InfoIcon size={18} className="mt-0.5 flex-none" />
        <span>
          <strong>Samostatné letenky.</strong> {INDEPENDENT_TICKETS_NOTICE}
        </span>
      </p>

      <div className="mt-10 flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_600px] flex-col gap-12">
          <section aria-labelledby="route-h">
            <h2 id="route-h" className="m-0 mb-4 font-display text-[30px] font-bold tracking-[-0.02em]">
              Trasa
            </h2>
            <div className="rounded-[22px] border border-line bg-white px-5 pt-5 sm:px-6">
              <RouteTimeline itinerary={itinerary} />
            </div>
            {itinerary.warnings.length > 0 && (
              <ul className="m-0 mt-3 list-none p-0 text-sm text-sun-fg">
                {itinerary.warnings.map((w) => (
                  <li key={w}>• {w}</li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="flights-h">
            <h2 id="flights-h" className="m-0 mb-1 font-display text-[30px] font-bold tracking-[-0.02em]">
              Lety
            </h2>
            <p className="m-0 mb-4 text-[15px] text-muted">Každý let kupuješ zvlášť. Cenu ověř u aerolinky — tady je orientační.</p>
            <ol className="m-0 list-none overflow-hidden rounded-[22px] border border-line bg-white p-0">
              {itinerary.legs.map((leg, i) => (
                <LegCard key={`${leg.from}-${leg.to}-${leg.date}`} leg={leg} index={i} total={itinerary.legs.length} itineraryId={itinerary.id} adults={guests} now={nowDate} canRefresh={liveRefresh && !expired && leg.date > today} />
              ))}
            </ol>
          </section>

          <section aria-labelledby="stays-h">
            <h2 id="stays-h" className="m-0 mb-1 font-display text-[30px] font-bold tracking-[-0.02em]">
              Ubytování
            </h2>
            <p className="m-0 mb-4 text-[15px] text-muted">Termíny odpovídají skutečnému příletu a odletu. Tripwise nezobrazuje ceny ubytování — jen připravené hledání.</p>
            <div role="radiogroup" aria-label="Styl ubytování" className="mb-4 grid max-w-md gap-1 rounded-xl bg-sand p-1" style={{ gridTemplateColumns: `repeat(${ACCOMMODATION_OPTIONS.length}, minmax(0, 1fr))` }}>
              {ACCOMMODATION_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={preset === option.id}
                  onClick={() => setPreset(option.id)}
                  className={`min-h-11 truncate rounded-lg border-0 px-1.5 py-2 text-sm font-semibold ${preset === option.id ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,32,27,.15)]" : "bg-transparent text-body"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <ul className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))" }}>
              {itinerary.stays.map((stay) => {
                const link = stayBookingLink(stay, guests, preset);
                return (
                  <li key={stay.code} className="flex flex-col gap-2 rounded-[18px] border border-line bg-white p-5">
                    <span className="font-display text-xl font-bold">{stay.city}</span>
                    <span className="text-sm text-muted">
                      {formatDayShort(stay.arriveDate)} – {formatDayShort(stay.departDate)} · {nightsLabel(stay.nights)} · {guests} {pluralCz(guests, "host", "hosté", "hostů")}
                    </span>
                    <a href={link.url} target="_blank" rel="noopener noreferrer" className="tw-btn mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-[12px] bg-ink px-4 py-2.5 text-[15px] font-semibold text-white no-underline hover:text-white">
                      <HomeIcon size={16} />
                      Booking.com
                      <ExternalIcon size={14} />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside aria-labelledby="cost-h" className="flex flex-[1_1_320px] flex-col gap-4 self-start rounded-3xl border border-line bg-white p-6 shadow-aside lg:sticky lg:top-6">
          <div>
            <h2 id="cost-h" className="m-0 font-display text-2xl font-bold">
              Odhad nákladů
            </h2>
            <p className="m-0 mt-1 text-sm text-muted">Na osobu · {nightsLabel(m.totalNights)}</p>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-[14px] bg-canvas px-3.5 py-3">
            <span className="text-[15px] font-semibold">Cestující</span>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => setGuests(Math.max(1, guests - 1))} disabled={guests <= 1} aria-label="Ubrat cestujícího" className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold text-ink disabled:opacity-40">
                −
              </button>
              <span aria-live="polite" className="min-w-7 text-center text-lg font-bold">
                {guests}
              </span>
              <button type="button" onClick={() => setGuests(Math.min(8, guests + 1))} disabled={guests >= 8} aria-label="Přidat cestujícího" className="h-11 w-11 rounded-xl border border-line-strong bg-white text-xl font-semibold text-ink disabled:opacity-40">
                +
              </button>
            </div>
          </div>
          <dl className="m-0 flex flex-col gap-2.5">
            {itinerary.costLines.map((line) => (
              <div key={line.label} className="flex justify-between gap-3 text-[15px]">
                <dt className="text-body">
                  {line.label}
                  {line.note && <span className="block text-xs text-muted">{line.note}</span>}
                </dt>
                <dd className="m-0 whitespace-nowrap font-semibold">{formatCzk(line.valueCzk)}</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-baseline justify-between border-t border-line pt-3.5">
            <span className="font-semibold">Na osobu</span>
            <span className="font-display text-2xl font-bold text-forest">≈ {formatCzk(m.estimatedTotalCzk)}</span>
          </div>
          {guests > 1 && (
            <div className="flex items-baseline justify-between text-[15px]">
              <span className="text-body">Za {guests} cestující</span>
              <span className="font-bold">≈ {formatCzk(m.estimatedTotalCzk * guests)}</span>
            </div>
          )}
          <p className="m-0 text-xs text-muted">Bez jídla a vstupného. Ceny letenek jsou orientační (na osobu, pro {guests > 1 ? "více cestujících se mohou lišit" : "1 cestujícího"}).</p>
        </aside>
      </div>
    </main>
  );
}
