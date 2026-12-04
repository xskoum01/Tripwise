import { hasSchedule } from "@/lib/search/schedule";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { itinerarySignature } from "@/lib/flights/itinerarySignature";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { formatShortRange, originName } from "@/lib/format/czech";
import { searchDefaults, type Preferences } from "@/lib/preferences/model";
import { generateTitle } from "@/lib/savedSearches/storage";
import { parseTravelWish } from "@/lib/search/parseTravelWish";
import type { OriginAirport, TravelSearchRequest } from "@/lib/search/types";
import { toCzechCountry } from "@/lib/destinations/countries";
import { defaultCriteria, type TravelType, type WatchCriteria, type WatchDestination, type WatchRuleDraft } from "./model";
import { autoName, blankCriteria, kindOf } from "./opportunity";
import { scopeFromExplore, scopeOfOffer } from "./scope";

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

function destinationOf(offer: CatalogueOffer): WatchDestination {
  return { label: offer.city, codes: [offer.destinationCode], city: offer.city, country: toCzechCountry(offer.country) };
}

/** A flexible draft whose title is generated from its criteria (until the user types one). */
function flexibleDraft(criteria: WatchCriteria, source: WatchRuleDraft["source"]): WatchRuleDraft {
  return { kind: kindOf(criteria), title: autoName(criteria), titleAuto: true, criteria, source };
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

/** "Tuto destinaci i v jiných termínech" — same destination, any time, at this price or less. */
export function destinationDraft(offer: CatalogueOffer, preferences: DraftPreferences): WatchRuleDraft {
  return flexibleDraft(
    defaultCriteria({
      origins: originsFor(offer, preferences),
      destinations: [destinationOf(offer)],
      travelTypes: [],
      dates: { mode: "any" },
      minNights: Math.max(1, offer.nights - 2),
      maxNights: offer.nights + 2,
      targetPriceCzk: roundUp(offer.priceCzk, 100),
      directOnly: preferences.preferDirect,
      passengers: preferences.adults,
    }),
    { type: "trip-detail", ref: offer.id },
  );
}

function travelTypeOf(offer: CatalogueOffer): TravelType | undefined {
  if (offer.categories.includes("sea")) return "sea";
  if ((offer.weather?.maxTempC ?? -Infinity) >= 18) return "warm";
  if (offer.categories.includes("city")) return "city";
  return undefined;
}

/** "Podobné výlety" — same kind of trip in the same month and region, similar length and budget. */
export function similarHolidayDraft(offer: CatalogueOffer, preferences: DraftPreferences): WatchRuleDraft {
  const type = travelTypeOf(offer);
  return flexibleDraft(
    defaultCriteria({
      origins: originsFor(offer, preferences),
      travelTypes: type ? [type] : [],
      scope: scopeOfOffer(offer) ?? "world",
      dates: { mode: "month", month: offer.departDate.slice(0, 7) },
      minNights: Math.max(1, offer.nights - 2),
      maxNights: offer.nights + 2,
      targetPriceCzk: roundUp(offer.priceCzk * 1.2, 100),
      directOnly: preferences.preferDirect,
      passengers: preferences.adults,
    }),
    { type: "trip-detail", ref: offer.id },
  );
}

const MODE_TO_TYPE: Record<TravelSearchRequest["destinationMode"], TravelType | undefined> = { any: undefined, sea: "sea", warm: "warm", cityBreak: "city" };

/** One destination per city of the request's airports (Řím = FCO + CIA), or the requested country. */
function destinationsOfRequest(request: TravelSearchRequest): WatchDestination[] | undefined {
  const codes = request.destinationCodes ?? [];
  if (codes.length > 0) {
    const byCity = new Map<string, WatchDestination>();
    for (const code of codes) {
      const profile = getDestinationProfile(code);
      const known = byCity.get(profile.city);
      if (known) known.codes = [...(known.codes ?? []), code];
      else byCity.set(profile.city, { label: profile.city, codes: [code], city: profile.city, country: toCzechCountry(profile.country) || undefined });
    }
    return [...byCity.values()];
  }
  if (request.destinationAreaLabel) return [{ label: request.destinationAreaLabel, country: request.destinationAreaLabel }];
  return undefined;
}

/** A whole calendar month as a departure window = "V konkrétním měsíci" (same meaning). */
function datesOfRequest(request: TravelSearchRequest): WatchCriteria["dates"] {
  // "Nejpozději zpět": the whole trip (earliest departure … latest return) — the watch's range mode.
  if (request.latestReturn) return { mode: "range", from: request.dateFrom ?? new Date().toISOString().slice(0, 10), to: request.latestReturn };
  if (!request.dateFrom || !request.dateTo) return { mode: "any" };
  const month = request.dateFrom.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  if (request.dateFrom === `${month}-01` && request.dateTo === `${month}-${String(lastDay).padStart(2, "0")}`) return { mode: "month", month };
  // The search filters the departure date only: kept as such (never widened, never narrowed).
  return { mode: "window", from: request.dateFrom, to: request.dateTo, label: request.dateLabel };
}

/** Weekday and time constraints of the search, kept as the search meant them (strict / soft). */
function scheduleOfRequest(request: TravelSearchRequest): WatchCriteria["schedule"] {
  const { departWeekdays, returnWeekdays, returnWeekdayLatest, departAfter, returnBy, noNightArrival, softConstraints } = request;
  const schedule = { departWeekdays, returnWeekdays, returnWeekdayLatest, departAfter, returnBy, noNightArrival, softConstraints };
  return hasSchedule(schedule) ? (Object.fromEntries(Object.entries(schedule).filter(([, v]) => v !== undefined)) as WatchCriteria["schedule"]) : undefined;
}

/**
 * Rule from the *effective* search request (wish parsed + advanced-filter
 * overrides + cleared constraints, i.e. the output of `buildSearchRequest`).
 * Everything explicit in the request is kept; nothing is re-read from
 * preferences or re-parsed from the text. `totalMaxCzk` is the client-side
 * "celý výlet do" filter.
 */
export function draftFromSearchRequest(request: TravelSearchRequest, options: { totalMaxCzk?: number; savedSearchId?: string } = {}): WatchRuleDraft {
  const type = MODE_TO_TYPE[request.destinationMode];
  const flightLimit = request.budgetType === "total" ? undefined : request.maxBudget;
  const totalLimits = [request.budgetType === "total" ? request.maxBudget : undefined, options.totalMaxCzk].filter((v): v is number => v !== undefined);
  const criteria = defaultCriteria({
    origins: [...request.origins],
    destinations: destinationsOfRequest(request),
    // "Víkend" alone is the weekend type; together with another type it stays a strict extra condition (AND), as in the search.
    travelTypes: type ? [type] : request.weekendOnly ? ["weekend"] : [],
    weekendOnly: type && request.weekendOnly ? true : undefined,
    scope: scopeFromExplore(request.exploreScope),
    dates: datesOfRequest(request),
    minNights: request.minNights,
    maxNights: request.maxNights,
    targetPriceCzk: flightLimit,
    budgetKind: "flight",
    maxTripCzk: totalLimits.length > 0 ? Math.min(...totalLimits) : undefined,
    directOnly: request.directOnly,
    minTemperatureC: request.minTemperatureC,
    passengers: request.adults ?? 1,
    schedule: scheduleOfRequest(request),
  });
  const wishTitle = request.wish.trim() ? generateTitle(request.wish) : undefined;
  return {
    kind: kindOf(criteria),
    title: wishTitle ?? autoName(criteria),
    titleAuto: !wishTitle,
    criteria,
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
  return { ...draftFromSearchRequest(request, { savedSearchId: search.id }), title: search.title, titleAuto: false };
}

/** Empty rule for the "Nový hlídač" form: airports from preferences, the next 3 months, at least 2 nights. */
export function blankDraft(preferences: DraftPreferences): WatchRuleDraft {
  return flexibleDraft(blankCriteria(preferences), { type: "manual" });
}
