"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { recallOffersByPublicId } from "@/lib/discovery/recentOffers";
import { favouritesStore } from "@/lib/favourites/favourites";
import { publicTripId, ROUTES } from "@/lib/routes";
import { TripDetail } from "./TripDetail";

const noop = () => () => {};

/**
 * The offer is not (or no longer) in the server catalogue. Show the saved
 * snapshot from favourites or this session's search results, clearly marked
 * as possibly outdated — otherwise an informative not-found state.
 */
export function MissingOfferFallback({ publicId, now }: { publicId: string; now: string }) {
  const favourites = favouritesStore.useValue();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  // Favourites and session offers are keyed by the internal id; the URL carries its public hash.
  const favouriteMatches = favourites.items.filter((item) => publicTripId(item.id) === publicId);
  const recentMatches = mounted && favouriteMatches.length === 0 ? recallOffersByPublicId(publicId) : [];
  // Exactly one match, or nothing: an ambiguous link must never show a different trip.
  const favourite = favouriteMatches.length === 1 ? favouriteMatches[0] : undefined;
  const recent = recentMatches.length === 1 ? recentMatches[0] : undefined;
  const entry = favourite ? { offer: favourite.snapshot, photo: favourite.photo } : recent;

  if (!mounted) {
    return <main className="mx-auto min-h-[60vh] max-w-site px-4 py-16 sm:px-6" aria-busy="true" />;
  }

  if (entry) {
    return (
      <TripDetail
        offer={entry.offer}
        photo={entry.photo}
        now={now}
        notice="Tuto nabídku už v aktuálním katalogu nemáme — zobrazujeme údaje z doby, kdy jsi ji uložil(a) nebo viděl(a). Cena i dostupnost se mezitím mohly změnit."
      />
    );
  }

  return (
    <main className="mx-auto max-w-site px-4 py-16 sm:px-6">
      <div className="rounded-[28px] border border-dashed border-line-dashed bg-paper px-6 py-16 text-center">
        <p className="m-0 mb-2 font-display text-3xl font-bold">Tenhle výlet jsme nenašli</p>
        <p className="m-0 mx-auto mb-6 max-w-lg text-muted">Nabídka mohla vypršet a z katalogu zmizet. Podívej se na aktuální výlety nebo si najdi podobný ve vyhledávači.</p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <Link href="/" className="rounded-[14px] bg-forest px-[22px] py-3.5 font-semibold text-white no-underline hover:text-white">
            Objevovat výlety
          </Link>
          <Link href={ROUTES.search} className="rounded-[14px] border-[1.5px] border-ink bg-white px-5 py-[13px] font-semibold text-ink no-underline">
            Otevřít vyhledávač
          </Link>
        </div>
      </div>
    </main>
  );
}
