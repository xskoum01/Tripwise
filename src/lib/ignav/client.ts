import type { IgnavCalendarQuery, IgnavCalendarResponse, IgnavErrorBody, IgnavFareResponse, IgnavQueryBase, IgnavRoundTripQuery } from "./types";

/**
 * Minimal Ignav fare API client (server-only).
 *
 * The key travels only in the documented `X-Api-Key` header — never in a URL,
 * an error message or a saved response. Only successful requests are billed
 * by Ignav; failed ones (4xx/5xx) are not.
 */

const BASE_URL = "https://ignav.com/api";

export type IgnavErrorCode = "auth" | "billing" | "invalid" | "not_found" | "upstream" | "http" | "network" | "timeout";

export class IgnavError extends Error {
  constructor(
    message: string,
    readonly code: IgnavErrorCode,
  ) {
    super(message);
  }
}

/** The two endpoints Tripwise uses: a date calendar and an exact round-trip search. */
export interface IgnavFareSource {
  cheapestDates(query: IgnavCalendarQuery): Promise<IgnavCalendarResponse>;
  roundTrip(query: IgnavRoundTripQuery): Promise<IgnavFareResponse>;
}

function errorFor(status: number, body: IgnavErrorBody | undefined): IgnavError {
  const code = body?.error?.code;
  if (status === 401 || status === 403) return new IgnavError(`Ignav odmítl API klíč (HTTP ${status}).`, "auth");
  // 402 billing required (free allowance used up), 429 monthly spend limit reached.
  if (status === 402 || status === 429) return new IgnavError(`Ignav: vyčerpaný limit nebo chybí fakturace (HTTP ${status}${code ? `, ${code}` : ""}).`, "billing");
  if (status === 400) return new IgnavError(`Ignav odmítl dotaz${body?.error?.field ? ` (${body.error.field})` : ""}.`, "invalid");
  if (status === 404) return new IgnavError("Ignav tuto trasu nezná.", "not_found");
  if (status === 424) return new IgnavError("Ignav nedokázal dotaz dokončit (HTTP 424).", "upstream");
  return new IgnavError(`Ignav HTTP ${status}`, "http");
}

function stopsField(maxStops: number | undefined): { max_stops?: number } {
  return maxStops === undefined ? {} : { max_stops: Math.max(0, Math.min(2, Math.round(maxStops))) };
}

export class IgnavClient implements IgnavFareSource {
  constructor(
    private readonly apiKey: string,
    private readonly options: { market?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
  ) {}

  cheapestDates(query: IgnavCalendarQuery): Promise<IgnavCalendarResponse> {
    return this.post<IgnavCalendarResponse>("/fares/cheapest-dates", {
      ...this.base(query),
      departure_date_range: { start: query.from, end: query.to },
      stay_days: query.stayDays,
    });
  }

  roundTrip(query: IgnavRoundTripQuery): Promise<IgnavFareResponse> {
    return this.post<IgnavFareResponse>("/fares/round-trip", { ...this.base(query), departure_date: query.departureDate, return_date: query.returnDate });
  }

  private base(query: IgnavQueryBase) {
    return {
      origin: query.origin,
      destination: query.destination,
      adults: Math.max(1, Math.min(9, Math.round(query.adults))),
      ...stopsField(query.maxStops),
      market: this.options.market ?? "CZ",
    };
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const doFetch = this.options.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await doFetch(`${BASE_URL}${path}`, {
        method: "POST",
        headers: { "X-Api-Key": this.apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new IgnavError(timeout ? "Ignav neodpověděl včas." : "Ignav není dostupný.", timeout ? "timeout" : "network");
    }
    let parsed: unknown;
    try {
      parsed = await res.json();
    } catch {
      parsed = undefined;
    }
    if (!res.ok) throw errorFor(res.status, parsed as IgnavErrorBody | undefined);
    if (!parsed || typeof parsed !== "object") throw new IgnavError("Ignav vrátil neplatnou odpověď.", "http");
    return parsed as T;
  }
}
