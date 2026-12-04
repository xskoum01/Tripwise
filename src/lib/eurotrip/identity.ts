import { publicTripId } from "@/lib/routes/publicId";
import type { EurotripLeg } from "./types";

/**
 * Stable identity of a Eurotrip: the ordered legs' route and departure date.
 * Re-finding the same legs (another search, a price refresh) gives the same
 * id; prices, airlines and flight numbers never change it.
 */

export function legKey(leg: Pick<EurotripLeg, "from" | "to" | "date">): string {
  return `${leg.from}-${leg.to}@${leg.date}`;
}

export function eurotripId(legs: Array<Pick<EurotripLeg, "from" | "to" | "date">>): string {
  return publicTripId(`eurotrip:${legs.map(legKey).join("|")}`);
}
