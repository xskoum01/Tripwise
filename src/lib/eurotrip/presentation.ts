import { formatRelative } from "@/lib/format/czech";
import { eurotripPath } from "@/lib/routes";
import type { EurotripItinerary, EurotripLeg, EurotripRole, LegSource } from "./types";

/** Czech labels for the Eurotrip UI (client-safe, pure). */

export const ROLE_LABELS: Record<EurotripRole, string> = {
  recommended: "Doporučený výlet",
  cheapest: "Nejlevnější výlet",
  experience: "Nejlepší zážitek",
};

export const ROLE_HINTS: Record<EurotripRole, string> = {
  recommended: "nejlepší poměr ceny, zážitku a pohodlí",
  cheapest: "nejnižší součet letenek",
  experience: "nejzajímavější místa do +25 % ceny",
};

const SOURCE_LABELS: Record<LegSource, string> = {
  "google-explore": "orientační cena z Google Travel Explore",
  "google-calendar": "orientační cena z cenového kalendáře Google Flights",
  "google-flights": "cena konkrétního letu z Google Flights",
  fixture: "testovací data",
};

export function legSourceLabel(leg: EurotripLeg): string {
  return SOURCE_LABELS[leg.source];
}

/** Oldest price observation of the itinerary — the honest freshness of the whole trip. */
export function oldestObservation(itinerary: Pick<EurotripItinerary, "legs">): string | undefined {
  return itinerary.legs.map((l) => l.observedAt).sort()[0];
}

/** "orientační ceny z Google Flights, zjištěno před 2 h" */
export function freshnessText(itinerary: Pick<EurotripItinerary, "legs">, now: Date): string {
  const oldest = oldestObservation(itinerary);
  const verified = itinerary.legs.every((l) => l.completeness === "complete");
  return `${verified ? "ceny konkrétních letů" : "orientační ceny"} z Google Flights, zjištěno ${formatRelative(oldest, now)}`;
}

export const INDEPENDENT_TICKETS_NOTICE =
  "Každý let je samostatná letenka. Když se jeden let zpozdí nebo zruší a ty nestihneš další, aerolinka navazujícího letu ti nic nedluží. Nech si mezi lety rezervu (ideálně aspoň jednu noc), kupuj letenky s ohledem na podmínky změn a zvaž cestovní pojištění.";

/** Canonical detail URL of an itinerary. */
export function eurotripHref(itinerary: Pick<EurotripItinerary, "id" | "origin" | "stays">): string {
  return eurotripPath({ id: itinerary.id, origin: itinerary.origin, stops: itinerary.stays.map((s) => s.code) });
}
