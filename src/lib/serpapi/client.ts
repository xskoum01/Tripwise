import { dataFilePath, JsonFileStore, type DocumentStore } from "@/lib/storage/jsonFileStore";
import { checkBudget, emptyLedger, recordUsage, summarizeBudget, type AccountSnapshot, type BudgetSummary, type UsageLedger } from "./budget";
import { cacheKeyFor, FileResponseCache, type ResponseCache } from "./cache";
import { getSerpApiConfig, type SerpApiCategory, type SerpApiConfig } from "./config";
import { errorFromResponse, sanitize, SerpApiError } from "./errors";

/**
 * Shared server-side SerpApi client.
 *
 *  - the API key is read from the environment and only ever placed in the
 *    outgoing request URL; it never appears in errors, logs, diagnostics or
 *    anything returned to the browser
 *  - timeout, typed errors, rate-limit / quota detection
 *  - local response cache (+ SerpApi's own 1 h cache) and in-flight dedup
 *  - credit ledger with monthly / daily / hourly / category / per-action limits
 */

if (typeof window !== "undefined") {
  throw new Error("serpapi/client must only be imported on the server");
}

export type SerpApiEngine = "google_travel_explore" | "google_flights" | "google_flights_calendar";
export type SerpApiParams = { engine: SerpApiEngine } & Record<string, string>;

/** Per-action credit cap (see CreditBudget). */
export type CreditBudgetLike = { readonly maxCredits: number; readonly used: number; canSpend(): boolean; spend(credits: number): void };

export type SerpApiSearchOptions = {
  category: SerpApiCategory;
  /** Credit cap for the whole user action this request belongs to. */
  budget?: CreditBudgetLike;
  /** Manual actions may borrow unused allocation of other categories. */
  manual?: boolean;
  cacheTtlMinutes?: number;
  /** Force a fresh result (bypasses Tripwise's and SerpApi's cache). */
  noCache?: boolean;
};

export type SerpApiResult<T> = { data: T; fromCache: boolean; charged: number; ms: number; empty: boolean };

type Fetch = typeof fetch;

function isLedger(value: unknown): value is UsageLedger {
  return typeof value === "object" && value !== null && (value as UsageLedger).version === 1 && typeof (value as UsageLedger).months === "object";
}

const SEARCH_URL = "https://serpapi.com/search.json";
const ACCOUNT_URL = "https://serpapi.com/account.json";
const ACCOUNT_REFRESH_MS = 10 * 60 * 1000;
const EMPTY_PATTERNS = ["hasn't returned any results", "no results"];

export class SerpApiClient {
  private readonly inFlight = new Map<string, Promise<SerpApiResult<unknown>>>();
  private accountInFlight?: Promise<AccountSnapshot | undefined>;

  constructor(
    private readonly config: SerpApiConfig,
    private readonly ledger: DocumentStore<UsageLedger>,
    private readonly cache: ResponseCache,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.apiKey);
  }

  get settings(): SerpApiConfig {
    return { ...this.config, apiKey: this.config.apiKey ? "[configured]" : undefined };
  }

  async budgetSummary(): Promise<BudgetSummary> {
    return summarizeBudget(await this.ledger.read(), this.config, this.now());
  }

  /** Free Account API call (no credit). Cached for 10 minutes. */
  async refreshAccount(force = false): Promise<AccountSnapshot | undefined> {
    if (!this.config.apiKey) return undefined;
    const current = (await this.ledger.read()).account;
    if (!force && current && this.now().getTime() - new Date(current.fetchedAt).getTime() < ACCOUNT_REFRESH_MS) return current;
    if (this.accountInFlight) return this.accountInFlight;

    this.accountInFlight = (async () => {
      try {
        const url = `${ACCOUNT_URL}?api_key=${encodeURIComponent(this.config.apiKey!)}`;
        const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(10000) });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) throw errorFromResponse(res.status, typeof body.error === "string" ? body.error : undefined, this.config.apiKey);
        const snapshot: AccountSnapshot = {
          fetchedAt: this.now().toISOString(),
          planName: typeof body.plan_name === "string" ? body.plan_name : undefined,
          searchesPerMonth: num(body.searches_per_month),
          totalSearchesLeft: num(body.total_searches_left),
          thisMonthUsage: num(body.this_month_usage),
          thisHourSearches: num(body.this_hour_searches),
          rateLimitPerHour: num(body.account_rate_limit_per_hour),
          renewalDate: typeof body.plan_renewal_date === "string" ? body.plan_renewal_date : undefined,
        };
        await this.ledger.update((l) => ({ ...l, account: snapshot }));
        return snapshot;
      } finally {
        this.accountInFlight = undefined;
      }
    })();
    return this.accountInFlight;
  }

  /** Cached response for exactly these params, if any — no credit, no network, no ledger entry. */
  async peekCache<T = Record<string, unknown>>(params: SerpApiParams): Promise<T | undefined> {
    const full: Record<string, string> = { currency: this.config.currency, gl: this.config.gl, hl: this.config.hl, ...params };
    const cached = await this.cache.get(cacheKeyFor(full));
    return cached ? (cached.data as T) : undefined;
  }

  async search<T = Record<string, unknown>>(params: SerpApiParams, options: SerpApiSearchOptions): Promise<SerpApiResult<T>> {
    if (!this.config.apiKey) throw new SerpApiError("not_configured");

    const full: Record<string, string> = { currency: this.config.currency, gl: this.config.gl, hl: this.config.hl, ...params };
    const key = cacheKeyFor(full);

    if (!options.noCache) {
      const cached = await this.cache.get(key);
      if (cached) {
        await this.record({ engine: params.engine, category: options.category, charged: 0, fromCache: true, ok: true, ms: 0, note: "tripwise-cache" });
        return { data: cached.data as T, fromCache: true, charged: 0, ms: 0, empty: isEmpty(cached.data) };
      }
    }

    // Identical request already on its way (double click, parallel pages) → share it.
    const pending = this.inFlight.get(key);
    if (pending) {
      // The credit is charged once, to the request that actually went out.
      const shared = (await pending) as SerpApiResult<T>;
      return { ...shared, charged: 0, fromCache: true };
    }

    const promise = this.execute<T>(full, key, options);
    this.inFlight.set(key, promise as Promise<SerpApiResult<unknown>>);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async execute<T>(full: Record<string, string>, key: string, options: SerpApiSearchOptions): Promise<SerpApiResult<T>> {
    const engine = full.engine;
    if (options.budget && !options.budget.canSpend()) {
      throw new SerpApiError("budget_blocked", `limit ${options.budget.maxCredits} kreditů na jednu akci`);
    }
    const decision = checkBudget(await this.ledger.read(), this.config, options.category, this.now(), { manual: options.manual });
    if (!decision.allowed) throw new SerpApiError("budget_blocked", decision.reason);

    const query = new URLSearchParams({ ...full, ...(options.noCache ? { no_cache: "true" } : {}), api_key: this.config.apiKey! });
    const started = Date.now();
    let res: Response;
    try {
      res = await this.fetchImpl(`${SEARCH_URL}?${query.toString()}`, { signal: AbortSignal.timeout(this.config.timeoutMs), headers: { Accept: "application/json" } });
    } catch (error) {
      const ms = Date.now() - started;
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      await this.record({ engine, category: options.category, charged: 0, fromCache: false, ok: false, ms, note: timedOut ? "timeout" : "network" });
      throw new SerpApiError(timedOut ? "timeout" : "network", timedOut ? `${Math.round(this.config.timeoutMs / 1000)} s` : sanitize(error instanceof Error ? error.message : "", this.config.apiKey));
    }

    const ms = Date.now() - started;
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const message = typeof body.error === "string" ? body.error : undefined;

    if (!res.ok) {
      await this.record({ engine, category: options.category, charged: 0, fromCache: false, ok: false, ms, note: `HTTP ${res.status}` });
      throw errorFromResponse(res.status, message, this.config.apiKey);
    }

    const empty = Boolean(message && EMPTY_PATTERNS.some((p) => message.toLowerCase().includes(p))) || isEmpty(body);
    if (message && !empty) {
      // Search processed with an error other than "no results" — SerpApi does not charge errored searches.
      await this.record({ engine, category: options.category, charged: 0, fromCache: false, ok: false, ms, note: "error" });
      throw errorFromResponse(400, message, this.config.apiKey);
    }

    options.budget?.spend(1);
    await this.record({ engine, category: options.category, charged: 1, fromCache: false, ok: true, ms, note: empty ? "empty" : undefined });
    const ttl = options.cacheTtlMinutes ?? 60;
    if (ttl > 0) {
      const now = this.now();
      await this.cache.set(key, { storedAt: now.toISOString(), expiresAt: new Date(now.getTime() + ttl * 60000).toISOString(), engine, data: stripHeavyFields(body) });
    }
    return { data: stripHeavyFields(body) as T, fromCache: false, charged: 1, ms, empty };
  }

  private async record(entry: { engine: string; category: SerpApiCategory; charged: number; fromCache: boolean; ok: boolean; ms: number; note?: string }) {
    const now = this.now();
    await this.ledger.update((l) => recordUsage(l, { at: now.toISOString(), ...entry }, now));
  }

  async cacheEntries(): Promise<number> {
    return this.cache.count();
  }
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isEmpty(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return true;
  const b = body as Record<string, unknown>;
  const lists = ["destinations", "flights", "best_flights", "other_flights", "booking_options", "prices"].map((k) => b[k]).filter(Array.isArray) as unknown[][];
  return lists.length === 0 || lists.every((l) => l.length === 0);
}

/** Drops fields Tripwise never uses (thumbnails, raw-file links) — smaller cache, nothing API-related kept. */
function stripHeavyFields(body: Record<string, unknown>): Record<string, unknown> {
  const meta = (body.search_metadata ?? {}) as Record<string, unknown>;
  const safeMeta = {
    status: meta.status,
    created_at: meta.created_at,
    processed_at: meta.processed_at,
    total_time_taken: meta.total_time_taken,
    google_flights_url: meta.google_flights_url,
    google_travel_explore_url: meta.google_travel_explore_url,
    google_flights_calendar_url: meta.google_flights_calendar_url,
  };
  const { search_metadata: _m, search_parameters: _p, ...rest } = body;
  void _m;
  void _p;
  return JSON.parse(
    JSON.stringify({ ...rest, search_metadata: safeMeta }, (k, v) => (k === "thumbnail" || k === "airline_logo" || k === "airline_logos" || k === "serpapi_link" || k === "google_flights_serpapi_link" ? undefined : v)),
  );
}

let singleton: SerpApiClient | undefined;

export function getSerpApiClient(): SerpApiClient {
  if (!singleton) {
    const config = getSerpApiConfig();
    const ledger = new JsonFileStore<UsageLedger>(dataFilePath(config.dataDir, "serpapi-usage.json"), emptyLedger, isLedger);
    const cache = new FileResponseCache(dataFilePath(config.dataDir, "serpapi-cache"));
    singleton = new SerpApiClient(config, ledger, cache);
  }
  return singleton;
}
