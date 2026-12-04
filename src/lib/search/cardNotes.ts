import { offerIdFor } from "@/lib/discovery/offerId";
import type { ItineraryOption } from "./types";

/**
 * Per-trip notes that the result card shows under the dates: unverified or soft-missed weekday/time
 * wishes, and why a relaxed result is only an alternative. Keyed by the catalogue offer id the card
 * renders (the search results are shown as catalogue offers).
 */
export function noteLinesFor(trip: Pick<ItineraryOption, "scheduleNotes" | "relaxationReasons">): string[] {
  const lines = [...(trip.scheduleNotes ?? [])];
  if (trip.relaxationReasons?.length) lines.push(`Alternativa: ${trip.relaxationReasons.join(", ")}.`);
  return lines;
}

export function cardNotesById(trips: ItineraryOption[]): Record<string, string[]> {
  const notes: Record<string, string[]> = {};
  for (const trip of trips) {
    const lines = noteLinesFor(trip);
    if (lines.length === 0) continue;
    const id = offerIdFor(trip);
    notes[id] ??= lines;
  }
  return notes;
}
