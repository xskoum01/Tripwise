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

  it("times out and counts the credit as charged (SerpApi finishes and bills the search anyway)", async () => {
    const { impl } = mockFetch([{ delayMs: 500, body: explore }]);
    const { client, store } = makeClient(impl, testConfig({ timeoutMs: 50 }));
    const budget = new CreditBudget(1);
    expect((await errorOf(client.search(exploreParams, { ...opts, budget }))).code).toBe("timeout");
    expect((await client.budgetSummary()).usedThisMonth).toBe(1);
    expect(budget.used).toBe(1);
    expect((await store.read()).recent[0].note).toBe("timeout (assumed charged)");
  });

  it("does not charge a network failure that never reached SerpApi", async () => {
    const { impl } = mockFetch([{ throwError: new TypeError("fetch failed") }]);
    const { client } = makeClient(impl);
    const budget = new CreditBudget(1);
    expect((await errorOf(client.search(exploreParams, { ...opts, budget }))).code).toBe("network");
    expect(budget.used).toBe(0);
    expect(budget.remaining).toBe(1);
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

describe("hard credit enforcement (concurrency and boundaries)", () => {
  const params = (code: string) => ({ ...exploreParams, departure_id: code });
  const settled = (promises: Array<Promise<unknown>>) => Promise.allSettled(promises);
  const roomy = { dailyLimit: 100, hourlyLimit: 100 };

  it("concurrent requests of one action never exceed its cap (last credit taken once)", async () => {
    const { impl, calls } = mockFetch(Array.from({ length: 10 }, () => ({ body: explore, delayMs: 10 })));
    const { client } = makeClient(impl, testConfig(roomy));
    const budget = new CreditBudget(6);
    const outcomes = await settled(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"].map((c) => client.search(params(`X${c}`), { ...opts, budget })));
    expect(calls).toHaveLength(6);
    expect(budget.used).toBe(6);
    expect(outcomes.filter((o) => o.status === "rejected").every((o) => (o as PromiseRejectedResult).reason.code === "budget_blocked")).toBe(true);
    expect(client.pendingCredits).toBe(0);
  });

  it("a cap of 1 with two parallel origins sends one request", async () => {
    const { impl, calls } = mockFetch([{ body: explore, delayMs: 20 }, { body: explore, delayMs: 20 }]);
    const { client } = makeClient(impl, testConfig(roomy));
    const budget = new CreditBudget(1);
    await settled([client.search(params("PRG"), { ...opts, budget }), client.search(params("VIE"), { ...opts, budget })]);
    expect(calls).toHaveLength(1);
    expect(budget.used).toBe(1);
  });

  it("concurrent requests cannot overspend the global daily limit", async () => {
    const now = new Date();
    const ledger = recordUsage(emptyLedger(), { at: now.toISOString(), engine: "google_flights", category: "interactive", charged: 1, fromCache: false, ok: true, ms: 1 }, now);
    const { impl, calls } = mockFetch(Array.from({ length: 4 }, () => ({ body: explore, delayMs: 15 })));
    const { client } = makeClient(impl, testConfig({ dailyLimit: 2, hourlyLimit: 100 }), ledger);
    await settled(["A", "B", "C", "D"].map((c) => client.search(params(`Y${c}`), opts)));
    expect(calls).toHaveLength(1);
    expect((await client.budgetSummary()).usedToday).toBe(2);
  });

  it("concurrent requests cannot dip into the monthly reserve", async () => {
    // 32 left, reserve 30: exactly 2 may go out, however many run at once.
    const { impl, calls } = mockFetch(Array.from({ length: 5 }, () => ({ body: explore, delayMs: 15 })));
    const { client } = makeClient(impl, testConfig({ ...roomy, monthlyLimit: 32, reserveCredits: 30 }));
    await settled(["A", "B", "C", "D", "E"].map((c) => client.search(params(`Z${c}`), opts)));
    expect(calls).toHaveLength(2);
  });

  it("an errored (unbilled) request releases its reservation for the next one", async () => {
    const { impl, calls } = mockFetch([{ status: 400, body: { error: "Unsupported `departure_id` - XXX." } }, { body: explore }]);
    const { client } = makeClient(impl, testConfig(roomy));
    const budget = new CreditBudget(1);
    expect((await errorOf(client.search(params("XXX"), { ...opts, budget }))).code).toBe("bad_request");
    const ok = await client.search(params("PRG"), { ...opts, budget });
    expect(ok.charged).toBe(1);
    expect(calls).toHaveLength(2);
    expect(budget.used).toBe(1);
  });

  it("an empty but successful search is charged", async () => {
    const { impl } = mockFetch([{ body: { error: "Empty results for departure_id: \"PRG\" and arrival_area_id: \"/m/0j0k\".", search_information: { organic_results_state: "Fully empty" } } }]);
    const { client } = makeClient(impl, testConfig(roomy));
    const budget = new CreditBudget(2);
    const res = await client.search(params("PRG"), { ...opts, budget });
    expect(res.empty).toBe(true);
    expect(budget.used).toBe(1);
  });

  it("cache hits and shared in-flight requests cost nothing and are counted apart", async () => {
    const { impl, calls } = mockFetch([{ body: explore, delayMs: 10 }]);
    const { client, store } = makeClient(impl, testConfig(roomy));
    const budget = new CreditBudget(1);
    const [a, b] = await Promise.all([client.search(params("PRG"), { ...opts, budget }), client.search(params("PRG"), { ...opts, budget })]);
    const c = await client.search(params("PRG"), { ...opts, budget });
    expect(calls).toHaveLength(1);
    expect([a.charged, b.charged, c.charged].reduce((x, y) => x + y)).toBe(1);
    expect(c.fromCache).toBe(true);
    expect((await store.read()).recent.filter((e) => e.fromCache)).toHaveLength(1);
  });

  it("a cap of 0 sends nothing; the summary counts requests in flight", async () => {
    const { impl, calls } = mockFetch([{ body: explore, delayMs: 30 }]);
    const { client } = makeClient(impl, testConfig(roomy));
    expect((await errorOf(client.search(params("PRG"), { ...opts, budget: new CreditBudget(0) }))).code).toBe("budget_blocked");
    expect(calls).toHaveLength(0);
    const running = client.search(params("VIE"), opts);
    await new Promise((r) => setTimeout(r, 5));
    expect((await client.budgetSummary()).usedToday).toBe(1);
    await running;
    expect(client.pendingCredits).toBe(0);
    expect((await client.budgetSummary()).usedToday).toBe(1);
  });
});
