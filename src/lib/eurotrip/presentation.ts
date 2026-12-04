import { formatRelative, originGenitive } from "@/lib/format/czech";
import { eurotripPath } from "@/lib/routes";
import type { EurotripCoverage, EurotripItinerary, EurotripLeg, EurotripRole, LegSource } from "./types";

/** Czech labels for the Eurotrip UI (client-safe, pure). */

export const ROLE_LABELS: Record<EurotripRole, string> = {
  recommended: "Doporučený výlet",
  cheapest: "Nejlevnější výlet",
  experience: "Nejlepší zážitek",
};

export const ROLE_HINTS: Record<EurotripRole, string> = {
  recommended: "nejlepší poměr ceny, zážitku a pohodlí",
  cheapest: "nejnižší součet letenek",
  experience: "nejzajímavější místa do +25 % ceny za destinaci",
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

function joinCz(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} a ${items[items.length - 1]}`;
}

/**
 * Which selected airports the first flights were searched from — only when
 * some were left out (no technical wording about credits).
 */
export function coverageNote(coverage: EurotripCoverage): string | undefined {
  if (coverage.skipped.length === 0) return undefined;
  const covered = [...coverage.searched, ...coverage.cached];
  const skipped = joinCz(coverage.skipped.map(originGenitive));
  if (covered.length === 0) return `Odlety z ${skipped} se tentokrát nepodařilo prověřit.`;
  return `Odlety jsme prověřili z ${joinCz(covered.map(originGenitive))}. Z ${skipped} jsme tentokrát nehledali — jedno hledání pokryje jen část letišť. Návrat tam možný je; chceš-li odletět odtud, nech vybraná jen tato letiště.`;
}

/** "Přílet do Vídně – jiné letiště než odlet (z Prahy)." when the trip ends elsewhere. */
export function returnAirportNote(itinerary: Pick<EurotripItinerary, "origin" | "returnAirport">): string | undefined {
  if (itinerary.origin === itinerary.returnAirport) return undefined;
  return `Přílet do ${originGenitive(itinerary.returnAirport)} – jiné letiště než odlet z ${originGenitive(itinerary.origin)}. Cestu mezi letišti počítáme v odhadu nákladů.`;
}
