import type { PricesForDatesQuery, TravelpayoutsPricesResponse, TravelpayoutsTicket } from "./types";

/**
 * Minimal Travelpayouts Data API client (server-only).
 *
 * The token travels only in the documented `X-Access-Token` header — never in
 * a URL — so it cannot leak through logs, error messages or saved responses.
 * Documented limit: 600 requests / minute for the v3 endpoints used here.
 */

const BASE_URL = "https://api.travelpayouts.com";
const DEFAULT_TIMEOUT_MS = 7000;

export class TravelpayoutsError extends Error {
  constructor(
    message: string,
    readonly code: "auth" | "rate_limit" | "http" | "api" | "network" | "timeout",
  ) {
    super(message);
  }
}

export type PricesResult = { tickets: TravelpayoutsTicket[]; currency: string };

export interface TravelpayoutsPriceSource {
  pricesForDates(query: PricesForDatesQuery): Promise<PricesResult>;
}

export class TravelpayoutsClient implements TravelpayoutsPriceSource {
  constructor(
    private readonly token: string,
    private readonly options: { currency?: string; market?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
  ) {}

  async pricesForDates(query: PricesForDatesQuery): Promise<PricesResult> {
    const currency = (this.options.currency ?? "czk").toLowerCase();
    const params = new URLSearchParams({
      origin: query.origin,
      departure_at: query.departureAt,
      one_way: String(query.oneWay),
      direct: String(query.direct),
      sorting: "price",
      unique: "false",
      currency,
      market: this.options.market ?? "cz",
      limit: String(query.limit),
      page: "1",
    });
    if (query.destination) params.set("destination", query.destination);
    if (query.returnAt) params.set("return_at", query.returnAt);
    const body = await this.get<TravelpayoutsPricesResponse>(`/aviasales/v3/prices_for_dates?${params.toString()}`);
    if (body.success === false) throw new TravelpayoutsError(body.error ?? "Travelpayouts vrátil chybu.", "api");
    return { tickets: body.data ?? [], currency: (body.currency ?? currency).toUpperCase() };
  }

  private async get<T>(path: string): Promise<T> {
    const doFetch = this.options.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await doFetch(`${BASE_URL}${path}`, {
        headers: { "X-Access-Token": this.token, Accept: "application/json", "Accept-Encoding": "gzip" },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new TravelpayoutsError(timeout ? "Travelpayouts neodpověděl včas." : "Travelpayouts není dostupný.", timeout ? "timeout" : "network");
    }
    if (res.status === 401 || res.status === 403) throw new TravelpayoutsError(`Travelpayouts odmítl token (HTTP ${res.status}).`, "auth");
    if (res.status === 429) throw new TravelpayoutsError("Travelpayouts: překročen limit požadavků (HTTP 429).", "rate_limit");
    if (!res.ok) throw new TravelpayoutsError(`Travelpayouts HTTP ${res.status}`, "http");
    try {
      return (await res.json()) as T;
    } catch {
      throw new TravelpayoutsError("Travelpayouts vrátil neplatnou odpověď.", "api");
    }
  }
}
