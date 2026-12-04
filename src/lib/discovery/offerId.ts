/**
 * Deterministic catalogue id for a round trip. Pure and client-safe so that
 * search results can link to their trip page (see `tripPath`) without a server round trip.
 *
 * Two observations of the same route, dates and airline map to the same id,
 * which is what drives catalogue deduplication.
 */
export type OfferIdInput = {
  origin: string;
  destinationAirportCode: string;
  dates: { depart: string; return: string };
  airline?: string;
};

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function offerIdFor(input: OfferIdInput): string {
  const airline = slug(input.airline ?? "") || "letecka-spolecnost";
  return [input.origin, input.destinationAirportCode, input.dates.depart, input.dates.return, airline].map((part) => slug(part)).join("-");
}
