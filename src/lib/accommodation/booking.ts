/**
 * Booking.com search-link builder.
 *
 * Every parameter used here was verified manually in a browser (2026-12-02)
 * by loading the generated URL and checking that Booking.com shows the value
 * as applied (dates, occupancy, currency, sort order, ticked filters):
 *
 *   ss, checkin, checkout, group_adults, no_rooms, group_children,
 *   selected_currency=CZK, lang=cs                      → applied
 *   order=price                                          → "Cena (od nejnižší)"
 *   order=bayesian_review_score                          → "Nejvyšší hodnocení s nejvíce komentáři"
 *   nflt review_score=80 / review_score=90               → "Velmi dobré: 8+" / "Fantastické: 9+"
 *   nflt roomfacility=38                                 → "Vlastní koupelna"
 *   nflt distance=1000                                   → "Méně než 1 km" (od hledaného místa)
 *   nflt ht_beach=1                                      → "U pláže"
 *   nflt ht_id=204 / ht_id=201                           → "Hotely" / "Apartmány"
 *
 *   NOT working: order=review_score_and_price (silently ignored) — not used.
 *
 * Booking.com may change these parameters at any time. Anything not listed
 * above is shown to the user only as a manual recommendation, never as
 * "applied". Tripwise does not use any Booking.com API and shows no prices.
 */

export type AccommodationPresetId = "budget" | "value" | "premium";

export type DestinationKind = "beach" | "city";

export type BookingSearchInput = {
  destination: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  adults: number;
  rooms?: number;
  currency?: "CZK" | "EUR";
};

type BookingFilter = { code: string; label: string };

export type AccommodationPreset = {
  id: AccommodationPresetId;
  name: string;
  tagline: string;
  /** Short bullet points shown on the preset card. */
  highlights: string[];
};

export type BookingLink = {
  url: string;
  presetId: AccommodationPresetId;
  /** Human-readable list of what the link really applies (verified parameters only). */
  applied: string[];
  /** Preferences we cannot set through the URL — the user should set them on Booking.com. */
  manualRecommendations: string[];
};

export const ACCOMMODATION_PRESETS: AccommodationPreset[] = [
  {
    id: "budget",
    name: "Úsporně",
    tagline: "Nejlevnější dobře hodnocené ubytování",
    highlights: ["Hodnocení hostů 8+", "Vlastní koupelna", "Od nejlevnějšího"],
  },
  {
    id: "value",
    name: "Nejlepší poměr",
    tagline: "Dobrá poloha za rozumnou cenu",
    highlights: ["Hodnocení hostů 8+", "Blízko centra nebo pláže", "Vyvážená cena a kvalita"],
  },
  {
    id: "premium",
    name: "Komfort",
    tagline: "To nejlepší, co destinace nabízí",
    highlights: ["Hodnocení hostů 9+", "Výborná poloha", "Hotely a apartmány"],
  },
];

const F = {
  rating8: { code: "review_score=80", label: "hodnocení 8+" },
  rating9: { code: "review_score=90", label: "hodnocení 9+" },
  privateBathroom: { code: "roomfacility=38", label: "vlastní koupelna" },
  centre: { code: "distance=1000", label: "do 1 km od centra" },
  beach: { code: "ht_beach=1", label: "u pláže" },
  hotels: { code: "ht_id=204", label: "hotely" },
  apartments: { code: "ht_id=201", label: "apartmány" },
} satisfies Record<string, BookingFilter>;

type PresetRecipe = { filters: BookingFilter[]; order?: { code: string; label: string }; manual: string[] };

function recipeFor(preset: AccommodationPresetId, kind: DestinationKind): PresetRecipe {
  switch (preset) {
    case "budget":
      return {
        filters: [F.rating8, F.privateBathroom],
        order: { code: "price", label: "od nejlevnějšího" },
        manual: ["Zkontroluj poplatky za úklid a městskou taxu — Booking je ukáže až v detailu."],
      };
    case "value":
      return {
        filters: [F.rating8, kind === "beach" ? F.beach : F.centre],
        manual:
          kind === "beach"
            ? ["Pokud chceš i centrum města, porovnej polohu na mapě (filtr „U pláže“ centrum nehlídá)."]
            : ["V mapě si ověř, že je ubytování blízko MHD nebo starého města."],
      };
    case "premium":
      return {
        filters: [F.rating9, F.hotels, F.apartments, ...(kind === "city" ? [F.centre] : [])],
        order: { code: "bayesian_review_score", label: "nejvyšší hodnocení" },
        manual: [
          "Hodnocení polohy 9+ nastav ručně v detailu ubytování (Booking ho přes odkaz nastavit nedovolí).",
          ...(kind === "beach" ? ["Pro pobyt u moře zaškrtni ručně filtr „U pláže“."] : []),
        ],
      };
  }
}

function roomsFor(adults: number, rooms?: number): number {
  if (rooms && rooms > 0) return Math.min(rooms, adults);
  return Math.max(1, Math.ceil(adults / 2));
}

export function buildBookingLink(input: BookingSearchInput, preset: AccommodationPresetId, kind: DestinationKind): BookingLink {
  const adults = Math.min(30, Math.max(1, Math.round(input.adults)));
  const rooms = roomsFor(adults, input.rooms);
  const recipe = recipeFor(preset, kind);

  const params = new URLSearchParams({
    ss: input.destination,
    checkin: input.checkIn,
    checkout: input.checkOut,
    group_adults: String(adults),
    no_rooms: String(rooms),
    group_children: "0",
    selected_currency: input.currency ?? "CZK",
    lang: "cs",
  });
  if (recipe.order) params.set("order", recipe.order.code);
  if (recipe.filters.length > 0) params.set("nflt", recipe.filters.map((f) => f.code).join(";"));

  return {
    url: `https://www.booking.com/searchresults.cs.html?${params.toString()}`,
    presetId: preset,
    applied: [...recipe.filters.map((f) => f.label), ...(recipe.order ? [recipe.order.label] : [])],
    manualRecommendations: recipe.manual,
  };
}

/**
 * Pure seaside destinations get beach-oriented presets. Cities by the sea
 * (Barcelona, Lisabon, Nice …) stay city-oriented — "close to the centre"
 * is the better default there.
 */
export function destinationKindFor(categories: string[]): DestinationKind {
  return categories.includes("sea") && !categories.includes("city") ? "beach" : "city";
}
