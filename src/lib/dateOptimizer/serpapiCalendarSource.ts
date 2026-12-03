import { calendarParams, calendarToItineraries, searchCalendar, type CalendarResponse } from "@/lib/serpapi/calendar";
import type { SerpApiClient } from "@/lib/serpapi/client";
import type { SerpApiCategory, SerpApiConfig } from "@/lib/serpapi/config";
import type { CalendarSource } from "./optimizer";

/** CalendarSource backed by the shared SerpApi client (cache, ledger, credit caps). */
export function serpApiCalendarSource(client: SerpApiClient, config: SerpApiConfig, options: { category: SerpApiCategory; manual: boolean }): CalendarSource {
  return {
    async peek(query) {
      const data = await client.peekCache<CalendarResponse>(calendarParams(query));
      return data ? calendarToItineraries(data, { origin: query.origin, destination: query.destination, currency: config.currency, adults: query.adults, directOnly: query.directOnly }) : undefined;
    },
    async fetch(query, { budget, cacheTtlMinutes }) {
      return searchCalendar(client, query, { category: options.category, manual: options.manual, budget, cacheTtlMinutes, currency: config.currency });
    },
    async remainingCredits() {
      return (await client.budgetSummary()).remaining;
    },
  };
}
