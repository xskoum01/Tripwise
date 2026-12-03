import { describe, expect, it } from "vitest";
import { CreditBudget, emptyLedger, recordUsage, type UsageLedger } from "../budget";
import { SerpApiError } from "../errors";
import explore from "./fixtures/explore-prg.json";
import { makeClient, mockFetch, testConfig, TEST_KEY } from "./helpers";

const exploreParams = { engine: "google_travel_explore" as const, departure_id: "PRG" };
const opts = { category: "interactive" as const, cacheTtlMinutes: 60 };

function errorOf(promise: Promise<unknown>) {
  return promise.then(
    () => {
      throw new Error("expected rejection");
    },
    (e: unknown) => e as SerpApiError,
  );
}

describe("SerpApiClient", () => {
  it("throws not_configured without an API key and never calls the network", async () => {
    const { impl, calls } = mockFetch([]);
    const { client } = makeClient(impl, testConfig({ apiKey: undefined }));
    const error = await errorOf(client.search(exploreParams, opts));
    expect(error.code).toBe("not_configured");
    expect(calls).toHaveLength(0);
  });

  it("maps invalid credentials to auth and never leaks the key", async () => {
    const { impl } = mockFetch([{ status: 401, body: { error: `Invalid API key. Your API key should be here: api_key=${TEST_KEY}` } }]);
    const { client, store } = makeClient(impl);
    const error = await errorOf(client.search(exploreParams, opts));
    expect(error.code).toBe("auth");
    expect(error.message).not.toContain(TEST_KEY);
    expect(error.detail ?? "").not.toContain(TEST_KEY);
    expect(JSON.stringify(await store.read())).not.toContain(TEST_KEY);
  });

  it("detects an exhausted monthly quota vs. hourly rate limiting", async () => {
    const quota = makeClient(mockFetch([{ status: 429, body: { error: "Your account has run out of searches." } }]).impl);
    expect((await errorOf(quota.client.search(exploreParams, opts))).code).toBe("quota_exhausted");
    const rate = makeClient(mockFetch([{ status: 429, body: { error: "Hourly throughput limit reached." } }]).impl);
    expect((await errorOf(rate.client.search(exploreParams, opts))).code).toBe("rate_limited");
  });

  it("reports unsupported airports as bad_request and does not charge a credit", async () => {
    const { impl } = mockFetch([{ status: 400, body: { error: "Unsupported `departure_id` - XXX." } }]);
    const { client } = makeClient(impl);
    expect((await errorOf(client.search({ ...exploreParams, departure_id: "XXX" }, opts))).code).toBe("bad_request");
    expect((await client.budgetSummary()).usedThisMonth).toBe(0);
  });

  it("times out and records no credit", async () => {
    const { impl } = mockFetch([{ delayMs: 500, body: explore }]);
    const { client } = makeClient(impl, testConfig({ timeoutMs: 50 }));
    expect((await errorOf(client.search(exploreParams, opts))).code).toBe("timeout");
    expect((await client.budgetSummary()).usedThisMonth).toBe(0);
  });

  it("treats 'no results' as an empty (charged) result, not an error", async () => {
    const { impl } = mockFetch([{ status: 200, body: { error: "Google Flights hasn't returned any results for this query.", search_metadata: { status: "Success" } } }]);
    const { client } = makeClient(impl);
    const res = await client.search({ engine: "google_flights", departure_id: "PED", arrival_id: "JTR" }, opts);
    expect(res.empty).toBe(true);
    expect(res.charged).toBe(1);
  });

  it("serves repeated searches from cache and dedups concurrent identical requests", async () => {
    const { impl, calls } = mockFetch([{ body: explore, delayMs: 20 }]);
    const { client } = makeClient(impl);
    const [a, b] = await Promise.all([client.search(exploreParams, opts), client.search(exploreParams, opts)]);
    expect(calls).toHaveLength(1);
    expect(a.charged + b.charged).toBe(1);
    const c = await client.search(exploreParams, opts);
    expect(c.fromCache).toBe(true);
    expect(c.charged).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("never stores the API key or SerpApi API links in the cache", async () => {
    const { impl, calls } = mockFetch([{ body: { ...explore, search_metadata: { ...explore.search_metadata, json_endpoint: "https://serpapi.com/searches/x.json" }, search_parameters: { api_key: TEST_KEY } } }]);
    const { client, cache } = makeClient(impl);
    const res = await client.search(exploreParams, opts);
    expect(JSON.stringify(res.data)).not.toContain(TEST_KEY);
    expect(JSON.stringify(res.data)).not.toContain("serpapi.com");
    expect(await cache.count()).toBe(1);
    expect(calls[0].url).toContain("api_key="); // only the outgoing request carries it
  });

  it("enforces the per-action credit cap", async () => {
    const { impl } = mockFetch([{ body: explore }, { body: explore }]);
    const { client } = makeClient(impl);
    const budget = new CreditBudget(1);
    await client.search(exploreParams, { ...opts, budget });
    const error = await errorOf(client.search({ ...exploreParams, departure_id: "VIE" }, { ...opts, budget }));
    expect(error.code).toBe("budget_blocked");
  });

  it("blocks when only the reserve is left, the daily limit is hit or a category is spent", async () => {
    const now = new Date();
    const spend = (ledger: UsageLedger, category: "interactive" | "discovery", n: number) => {
      let l = ledger;
      for (let i = 0; i < n; i += 1) l = recordUsage(l, { at: now.toISOString(), engine: "google_flights", category, charged: 1, fromCache: false, ok: true, ms: 1 }, now);
      return l;
    };
    const reserve = makeClient(mockFetch([]).impl, testConfig({ monthlyLimit: 40, reserveCredits: 30, dailyLimit: 100, hourlyLimit: 100 }), spend(emptyLedger(), "discovery", 10));
    expect((await errorOf(reserve.client.search(exploreParams, opts))).code).toBe("budget_blocked");

    const daily = makeClient(mockFetch([]).impl, testConfig({ dailyLimit: 2, hourlyLimit: 100 }), spend(emptyLedger(), "discovery", 2));
    expect((await errorOf(daily.client.search(exploreParams, opts))).code).toBe("budget_blocked");

    const cfg = testConfig({ dailyLimit: 100, hourlyLimit: 100, allocations: { discovery: 120, interactive: 2, accommodation: 40, testing: 30 } });
    const category = makeClient(mockFetch([{ body: explore }]).impl, cfg, spend(emptyLedger(), "interactive", 2));
    expect((await errorOf(category.client.search(exploreParams, opts))).code).toBe("budget_blocked");
    // a manual action may borrow unused allocation from other categories
    const res = await category.client.search(exploreParams, { ...opts, manual: true });
    expect(res.charged).toBe(1);
  });

  it("uses the free Account API snapshot for the remaining quota", async () => {
    const { impl } = mockFetch([{ body: { plan_name: "Free Plan", searches_per_month: 250, total_searches_left: 239, this_month_usage: 11 } }]);
    const { client } = makeClient(impl);
    const account = await client.refreshAccount(true);
    expect(account?.totalSearchesLeft).toBe(239);
    const summary = await client.budgetSummary();
    expect(summary.remaining).toBe(239);
    expect(JSON.stringify(summary)).not.toContain(TEST_KEY);
  });
});
