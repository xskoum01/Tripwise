import type { CatalogueOffer } from "@/lib/discovery/types";
import { itinerarySignature } from "@/lib/flights/itinerarySignature";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { formatShortRange, monthLabel, originName } from "@/lib/format/czech";
import { searchDefaults, type Preferences } from "@/lib/preferences/model";
import { generateTitle } from "@/lib/savedSearches/storage";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import type { OriginAirport, TravelSearchRequest } from "@/lib/search/types";
import { defaultCriteria, type HolidayType, type WatchCriteria, type WatchRuleDraft } from "./model";
import { scopeOfOffer } from "./scope";

/**
 * Prefilled rule drafts (the user can edit them before saving): from a trip
 * offer, from the effective request of an intelligent search, or from a
 * saved search. Pure.
 */

type DraftPreferences = Pick<Preferences, "defaultOrigins" | "adults" | "preferDirect">;

const roundUp = (value: number, step: number) => Math.ceil(value / step) * step;
const unique = <T,>(values: T[]) => [...new Set(values)];

function originsFor(offer: CatalogueOffer, preferences: DraftPreferences): OriginAirport[] {
  return unique([offer.origin, ...preferences.defaultOrigins]);
}

function destinationOf(offer: CatalogueOffer) {
  return { label: offer.city, codes: [offer.destinationCode], city: offer.city, country: offer.country };
}

/** "Hlídat tento let" — this exact itinerary. */
export function exactFlightDraft(offer: CatalogueOffer, preferences: DraftPreferences): WatchRuleDraft {
  return {
    kind: "exact-flight",
    title: `${originName(offer.origin)} → ${offer.city}, ${formatShortRange(offer.departDate, offer.returnDate)}`,
    criteria: defaultCriteria({
      origins: [offer.origin],
      destination: destinationOf(offer),
      dates: { mode: "exact", departDate: offer.departDate, returnDate: offer.returnDate },
      minNights: offer.nights,
      maxNights: offer.nights,
      passengers: preferences.adults,
    }),
    exact: { offerId: offer.id, signature: itinerarySignature(offer.flight.outbound, offer.flight.inbound), snapshot: offer },
    source: { type: "trip-detail", ref: offer.id },
  };
}

/** "Hlídat tuto destinaci i v jiných termínech" — same destination, any date, at this price or less. */
export function destinationDraft(offer: CatalogueOffer, preferences: DraftPreferences): WatchRuleDraft {
  return {
    kind: "destination",
    title: `${offer.city} i v jiných termínech`,
    criteria: defaultCriteria({
      origins: originsFor(offer, preferences),
      destination: destinationOf(offer),
      minNights: Math.max(1, offer.nights - 2),
      maxNights: offer.nights + 2,
      targetPriceCzk: roundUp(offer.priceCzk, 100),
      directOnly: preferences.preferDirect,
      passengers: preferences.adults,
    }),
    source: { type: "trip-detail", ref: offer.id },
  };
}

function holidayTypeOf(offer: CatalogueOffer): HolidayType {
  if (offer.categories.includes("sea")) return "sea";
  if ((offer.weather?.maxTempC ?? -Infinity) >= 18) return "warm";
  if (offer.categories.includes("city")) return "city";
  return "any";
}

const HOLIDAY_WORD: Record<HolidayType, string> = { sea: "u moře", warm: "za teplem", city: "ve městě", any: "" };

/** "Hlídat podobné dovolené" — same kind of holiday in the same month, similar length and budget. */
export function similarHolidayDraft(offer: CatalogueOffer, preferences: DraftPreferences): WatchRuleDraft {
  const type = holidayTypeOf(offer);
  const month = offer.departDate.slice(0, 7);
  return {
    kind: "holiday",
    title: [`Podobná dovolená${HOLIDAY_WORD[type] ? ` ${HOLIDAY_WORD[type]}` : ""}`, monthLabel(month)].join(" · "),
    criteria: defaultCriteria({
      origins: originsFor(offer, preferences),
      holidayType: type,
      scope: scopeOfOffer(offer) ?? "world",
      dates: { mode: "month", month },
      minNights: Math.max(1, offer.nights - 2),
      maxNights: offer.nights + 2,
      targetPriceCzk: roundUp(offer.priceCzk * 1.2, 100),
      directOnly: preferences.preferDirect,
      passengers: preferences.adults,
    }),
    source: { type: "trip-detail", ref: offer.id },
  };
}

const MODE_TO_HOLIDAY: Record<TravelSearchRequest["destinationMode"], HolidayType> = { any: "any", sea: "sea", warm: "warm", cityBreak: "city" };

/**
 * Rule from the *effective* search request (wish parsed + advanced-filter
 * overrides + cleared constraints, i.e. the output of `buildSearchRequest`).
 * Everything explicit in the request is kept; nothing is re-read from
 * preferences here. `totalMaxCzk` is the client-side "celý výlet do" filter.
 */
export function draftFromSearchRequest(request: TravelSearchRequest, options: { totalMaxCzk?: number; savedSearchId?: string } = {}): WatchRuleDraft {
  const codes = request.destinationCodes ?? [];
  const destination =
    codes.length > 0
      ? { label: unique(codes.map((code) => getDestinationProfile(code).city)).join(", "), codes }
      : request.destinationAreaLabel
        ? { label: request.destinationAreaLabel, country: request.destinationAreaLabel }
        : undefined;
  const dates: WatchCriteria["dates"] = request.dateFrom && request.dateTo ? { mode: "window", from: request.dateFrom, to: request.dateTo, label: request.dateLabel } : { mode: "any" };
  const total = options.totalMaxCzk !== undefined && request.maxBudget === undefined;
  const budgetKind = total || request.budgetType === "total" ? "total" : "flight";
  const targetPriceCzk = total ? options.totalMaxCzk : request.maxBudget;
  const holidayType = MODE_TO_HOLIDAY[request.destinationMode] ?? "any";
  const kind = destination ? "destination" : holidayType !== "any" || dates.mode !== "any" ? "holiday" : "opportunity";
  return {
    kind,
    title: request.wish.trim() ? generateTitle(request.wish) : "Hlídané hledání",
    criteria: defaultCriteria({
      origins: [...request.origins],
      destination,
      holidayType,
      // A world region of the search ("Asie", "Karibik", "exotika") watches everything outside Europe.
      scope: request.exploreScope === "europe" ? "europe" : !request.exploreScope || request.exploreScope === "world" ? "world" : "exotic",
      dates,
      minNights: request.minNights,
      maxNights: request.maxNights,
      targetPriceCzk,
      budgetKind,
      directOnly: request.directOnly,
      minTemperatureC: request.minTemperatureC,
      passengers: request.adults ?? 1,
    }),
    source: options.savedSearchId ? { type: "saved-search", ref: options.savedSearchId } : { type: "search" },
  };
}

/**
 * "Hlídat toto hledání" for a saved search: its wish parsed the same way a
 * search starts (preferences as defaults, the wish wins). The saved search
 * itself is left unchanged.
 */
export function draftFromSavedSearch(search: { id: string; wish: string; title: string }, preferences: Preferences): WatchRuleDraft {
  const d = searchDefaults(preferences);
  const request = parseTravelWish(search.wish, { origins: d.origins, adults: d.adults, baggage: d.baggage, avoidEarlyFlights: d.avoidEarlyFlights, directOnly: d.directOnlyFilter });
  return { ...draftFromSearchRequest(request, { savedSearchId: search.id }), title: search.title };
}

/** Empty rule for the "Nový hlídač" editor. */
export function blankDraft(preferences: DraftPreferences): WatchRuleDraft {
  return {
    kind: "opportunity",
    title: "Výhodné výlety",
    criteria: defaultCriteria({ origins: [...preferences.defaultOrigins], targetPriceCzk: 2000, directOnly: preferences.preferDirect, passengers: preferences.adults }),
    source: { type: "manual" },
  };
}
