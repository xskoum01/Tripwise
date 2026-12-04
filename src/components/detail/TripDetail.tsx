"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ACCOMMODATION_PRESETS, buildBookingLink, destinationKindFor, type AccommodationPresetId } from "@/lib/accommodation/booking";
import type { DestinationPhoto } from "@/lib/destinations/photos";
import { flightVariantsFor } from "@/lib/discovery/browse";
import { buildCostBreakdown } from "@/lib/discovery/costBreakdown";
import { freshnessLabel, priceKindOf, PRICE_KIND_SHORT } from "@/lib/discovery/presentation";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { useFavourites } from "@/lib/favourites/favourites";
import { resolveBookingPlan } from "@/lib/flights/bookingPlan";
import { buildFlightFallback } from "@/lib/flights/flightLink";
import { dateOf, formatCzk, formatDayShort, formatLongRange, formatRelative, nightsLabel, originGenitive } from "@/lib/format/czech";
import { usePreferences } from "@/lib/preferences/preferences";
import type { PriceInsight } from "@/lib/intelligence/priceEvidence";
import { tripAlternatives } from "@/lib/intelligence/tripAlternatives";
import { DestinationImage } from "@/components/trips/DestinationImage";
import { PriceInsightBadge } from "@/components/trips/PriceInsightBadge";
import { ArrowLeftIcon, HeartIcon, HomeIcon, PlaneSmallIcon, ShareIcon } from "@/components/ui/icons";
import { WatchMenu } from "@/components/watch/WatchMenu";
import { AccommodationSection } from "./AccommodationSection";
import { AlternativesSection } from "./AlternativesSection";
import { CostAside } from "./CostAside";
import { DateSelector, tripHref } from "./DateSelector";
import { FlightSection } from "./FlightSection";
import { FlightVariants } from "./FlightVariants";
import { FlightTicketsAction } from "./FlightTicketsAction";
import { OpenJawSection } from "./OpenJawSection";
import { WeatherSection } from "./WeatherSection";

export function TripDetail({
  offer: pageOffer,
  photo,
  now,
  notice,
  liveRefresh = false,
  openJaw = false,
  dates = [],
  variants = [],
  priceInsights = {},
}: {
  offer: CatalogueOffer;
  photo?: DestinationPhoto;
  now: string;
  notice?: string;
  liveRefresh?: boolean;
  /** Show the open-jaw comparison (OPEN_JAW_ENABLED and live prices available). */
  openJaw?: boolean;
  /** All known dates for this destination (incl. this one), from the catalogue. */
  dates?: CatalogueOffer[];
  /** Other flight combinations of those dates (catalogue offers not shown as a date). */
  variants?: CatalogueOffer[];
  /** Evidence-backed price labels by offer id (server-side, see lib/intelligence/priceEvidence). */
  priceInsights?: Record<string, PriceInsight[]>;
}) {
  const nowDate = useMemo(() => new Date(now), [now]);

  // "Vyber si termín" switches the shown date on the client (catalogue data, no
  // API call) and keeps the URL as a deep link to that date. A new offer from
  // the server (navigation, price refresh) becomes the selection again.
  const [selection, setSelection] = useState({ pageId: pageOffer.id, id: pageOffer.id });
  if (selection.pageId !== pageOffer.id) setSelection({ pageId: pageOffer.id, id: pageOffer.id });
  const selectedId = selection.pageId === pageOffer.id ? selection.id : pageOffer.id;
  const offer = selectedId === pageOffer.id ? pageOffer : ([...dates, ...variants].find((d) => d.id === selectedId) ?? pageOffer);
  // "Varianty letu" for the selected date and departure airport — already loaded offers only.
  const flightVariants = useMemo(() => flightVariantsFor([pageOffer, ...dates, ...variants], offer), [pageOffer, dates, variants, offer]);
  // The date card stays selected while another flight variant of that date is shown.
  const selectedDateId = dates.find((d) => d.origin === offer.origin && d.departDate === offer.departDate && d.returnDate === offer.returnDate)?.id ?? offer.id;

  const shownId = useRef<string | null>(null);
  function selectDate(next: CatalogueOffer) {
    shownId.current = next.id;
    setSelection({ pageId: pageOffer.id, id: next.id });
  }

  // Keep the address bar (deep link) and tab title on the selected date. The
  // router's own state is kept as is on purpose: syncing it would remount the
  // page on the next router.refresh() (price refresh) and lose guests, the
  // accommodation style and the refresh message. Re-applied after every render
  // because router.refresh() restores the router's URL.
  useEffect(() => {
    const href = tripHref(offer.id);
    if (window.location.pathname === href) return;
    window.history.replaceState(window.history.state, "", href);
    document.title = `${offer.city} z ${originGenitive(offer.origin)} | Tripwise`;
  });

  // Client-side navigation scrolls to the page segment and hides the site header — start at the top.
  // Not when the server merely catches up with a date the user picked here.
  useEffect(() => {
    if (shownId.current !== pageOffer.id) window.scrollTo({ top: 0 });
    shownId.current = pageOffer.id;
  }, [pageOffer.id]);
  const { preferences } = usePreferences();
  const { isFavourite, add, remove } = useFavourites();
  const [guestsOverride, setGuests] = useState<number | null>(null);
  // The accommodation style starts from the preferences; a choice on this page wins.
  const [presetOverride, setPreset] = useState<AccommodationPresetId | null>(null);
  const preset = presetOverride ?? preferences.accommodation;
  const [shareState, setShareState] = useState<string | null>(null);
  const guests = guestsOverride ?? preferences.adults;

  // Other of the user's airports may be suggested; the selected one is always allowed.
  const alternatives = useMemo(
    () => tripAlternatives(offer, dates, { allowedOrigins: [...preferences.defaultOrigins, offer.origin] }),
    [offer, dates, preferences.defaultOrigins],
  );
  const insight = priceInsights[offer.id]?.[0];

  const saved = isFavourite(offer.id);
  const fresh = freshnessLabel(offer, nowDate);
  const kind = priceKindOf(offer);

  const bookingPlan = resolveBookingPlan(offer, guests);
  const fallback = buildFlightFallback(offer, guests);

  // Check-in on the real arrival date (overnight flights arrive the next day).
  const arrival = dateOf(offer.flight.outbound[offer.flight.outbound.length - 1]?.arrivalDateTime);
  const checkIn = arrival && arrival > offer.departDate ? arrival : offer.departDate;
  const checkOut = dateOf(offer.flight.inbound[0]?.departureDateTime) ?? offer.returnDate;
  const arrivalNote = checkIn !== offer.departDate ? `Přílet je až ${formatDayShort(checkIn)}, proto ubytování hledáme od tohoto dne.` : undefined;
  const bookingLink = buildBookingLink({ destination: offer.city, checkIn, checkOut, adults: guests, currency: "CZK" }, preset, destinationKindFor(offer.categories));
  const breakdown = buildCostBreakdown(offer, preset, guests);
  const styleName = ACCOMMODATION_PRESETS.find((p) => p.id === preset)?.name.toLowerCase() ?? "";

  async function share() {
    const url = window.location.href;
    const title = `${offer.city} za ${formatCzk(offer.priceCzk)} · Tripwise`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareState("Odkaz zkopírován");
    } catch {
      setShareState(null);
      return;
    }
    setTimeout(() => setShareState(null), 2200);
  }

  return (
    <main className="mx-auto max-w-site px-4 pb-20 pt-1 sm:px-6">
      <Link href="/" className="inline-flex items-center gap-2 pb-3.5 pt-2.5 text-[15px] font-semibold text-forest no-underline">
        <ArrowLeftIcon />
        Zpět na objevování
      </Link>

      {notice && <div className="mb-4 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] font-medium text-sun-fg">{notice}</div>}

      <section className="relative flex min-h-[420px] items-end overflow-hidden rounded-[28px] bg-night sm:min-h-[520px]">
        <DestinationImage photo={photo} city={offer.city} code={offer.destinationCode} sizes="(max-width: 1328px) 100vw, 1328px" priority showLabel={false} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(12,20,16,0.05) 40%, rgba(12,20,16,0.66) 100%)" }} />
        <div className="absolute right-[18px] top-[18px] z-[1] flex gap-2">
          <button
            type="button"
            onClick={() => (saved ? remove(offer.id) : add(offer, { photo }))}
            aria-pressed={saved}
            className="tw-btn inline-flex min-h-11 items-center gap-2 rounded-full border-0 bg-white px-4 py-3 text-[15px] font-semibold text-ink"
          >
            <HeartIcon filled={saved} />
            {saved ? "Uloženo" : "Uložit"}
          </button>
          <WatchMenu offer={offer} />
          <button type="button" onClick={share} aria-label="Sdílet výlet" className="tw-btn grid h-11 w-11 place-items-center rounded-full border-0 bg-white text-ink">
            <ShareIcon />
          </button>
          {shareState && (
            <span role="status" className="absolute right-0 top-14 whitespace-nowrap rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white">
              {shareState}
            </span>
          )}
        </div>
        <div className="relative flex flex-col gap-3 p-[clamp(20px,4vw,48px)] pb-14 text-white sm:pb-16">
          <span className="self-start rounded-full border border-white/40 bg-white/20 px-3 py-1.5 text-[13px] font-semibold backdrop-blur-sm">
            {PRICE_KIND_SHORT[kind]} · zkontrolováno {formatRelative(offer.lastCheckedAt, nowDate)}
            {fresh.freshness === "expired" ? " · nabídka vypršela" : fresh.freshness === "stale" ? " · dlouho neověřeno" : ""}
          </span>
          <h1 className="m-0 font-display text-[clamp(48px,7vw,92px)] font-bold leading-[0.95] tracking-[-0.035em]">{offer.city}</h1>
          <p className="m-0 text-[clamp(16px,1.6vw,19px)] text-[#F1EFEA]">
            {offer.country} · {formatLongRange(offer.departDate, offer.returnDate)} · {nightsLabel(offer.nights)} · {offer.flight.direct ? "přímý let" : "let s přestupem"} z{" "}
            {originGenitive(offer.origin)}
          </p>
        </div>
        {photo?.credit && (
          <a href={photo.credit.sourceUrl} target="_blank" rel="noopener noreferrer" className="absolute bottom-3 right-4 z-[1] max-w-[60%] truncate text-[11px] text-white/80 hover:text-white">
            Foto: {photo.credit.author} · {photo.credit.license} · Wikimedia Commons
          </a>
        )}
      </section>

      <section
        aria-label="Cena a rezervace"
        className="relative mx-0 -mt-9 flex flex-wrap items-center justify-between gap-5 rounded-[22px] bg-white px-6 py-5 shadow-float sm:mx-[clamp(12px,3vw,40px)]"
      >
        <div className="flex flex-wrap items-center gap-7">
          <div>
            <div className="text-[13px] font-semibold text-muted">Zpáteční letenka / os. · {kind === "verified" ? "ověřená cena" : kind === "current" ? "aktuální cena Google Flights" : "orientační cena"}</div>
            <div className="font-display text-4xl font-bold leading-[1.1] tracking-[-0.02em]">{formatCzk(offer.priceCzk)}</div>
            {insight && (
              <div className="mt-1.5 max-w-md">
                <PriceInsightBadge insight={insight} showDetail />
              </div>
            )}
          </div>
          <div className="hidden h-12 w-px bg-line sm:block" />
          <div>
            <div className="text-[13px] font-semibold text-muted">Celý výlet / os.</div>
            <div className="font-display text-[28px] font-bold leading-[1.2] text-forest">≈ {formatCzk(breakdown.perPersonCzk)}</div>
          </div>
        </div>
        <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">
          <FlightTicketsAction
            plan={bookingPlan}
            icon={<PlaneSmallIcon />}
            className="tw-btn inline-flex flex-1 items-center justify-center gap-2.5 rounded-[14px] bg-forest px-[22px] py-4 text-base font-semibold text-white no-underline hover:text-white sm:flex-none"
          />
          <a href={bookingLink.url} target="_blank" rel="noopener noreferrer" className="tw-btn inline-flex flex-1 items-center justify-center gap-2.5 rounded-[14px] bg-ink px-[22px] py-4 text-base font-semibold text-white no-underline hover:text-white sm:flex-none">
            <HomeIcon />
            Ubytování na Booking.com
          </a>
        </div>
      </section>

      <div className="mt-12 flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_600px] flex-col gap-14">
          {/* Date choice and its flight belong together — tighter than the gap between sections. */}
          <div className="flex flex-col gap-7">
            <DateSelector dates={dates} selectedId={selectedDateId} onSelect={selectDate} />
            <AlternativesSection alternatives={alternatives} onSelect={selectDate} />
            <FlightVariants variants={flightVariants} selectedId={offer.id} onSelect={selectDate} />
            <FlightSection offer={offer} plan={bookingPlan} fallback={fallback} now={nowDate} adults={guests} liveRefresh={liveRefresh} />
          </div>

          {/* Optional open-jaw comparison — explicit action, only where live prices can be fetched. */}
          {openJaw && <OpenJawSection key={offer.id} offer={offer} adults={guests} />}

          <AccommodationSection city={offer.city} checkIn={checkIn} checkOut={checkOut} arrivalNote={arrivalNote} guests={guests} preset={preset} onPreset={setPreset} link={bookingLink} />

          <WeatherSection weather={offer.weather} nights={offer.nights} />
        </div>

        <CostAside
          breakdown={breakdown}
          nights={offer.nights}
          styleName={styleName}
          onGuests={setGuests}
          flightAction={
            <FlightTicketsAction
              plan={bookingPlan}
              align="stretch"
              className="tw-btn inline-flex items-center justify-center gap-2 rounded-[14px] bg-forest px-[18px] py-[15px] text-center text-base font-semibold text-white no-underline hover:text-white"
            />
          }
          bookingUrl={bookingLink.url}
        />
      </div>
    </main>
  );
}
