import type { DocumentStore } from "@/lib/storage/jsonFileStore";
import { emptyLedger, type UsageLedger } from "../budget";
import { MemoryResponseCache } from "../cache";
import { SerpApiClient } from "../client";
import { getSerpApiConfig, type SerpApiConfig } from "../config";

export const TEST_KEY = "test_secret_key_1234567890abcdef";

export class MemoryStore<T> implements DocumentStore<T> {
  constructor(private value: T) {}
  async read() {
    return this.value;
  }
  async write(value: T) {
    this.value = value;
  }
  async update(mutator: (current: T) => T | Promise<T>) {
    this.value = await mutator(this.value);
    return this.value;
  }
}

export type MockCall = { url: string };

/** fetch mock: returns queued responses and records (sanitised) calls. */
export function mockFetch(responses: Array<{ status?: number; body?: unknown; delayMs?: number; throwError?: Error }>) {
  const calls: MockCall[] = [];
  const queue = [...responses];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url });
    const next = queue.shift() ?? { status: 200, body: {} };
    if (next.delayMs) {
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, next.delayMs);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(t);
          reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
        });
      });
    }
    if (next.throwError) throw next.throwError;
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

export function testConfig(overrides: Partial<SerpApiConfig> = {}): SerpApiConfig {
  return { ...getSerpApiConfig({} as NodeJS.ProcessEnv), apiKey: TEST_KEY, timeoutMs: 5000, ...overrides };
}

export function makeClient(fetchImpl: typeof fetch, config: SerpApiConfig = testConfig(), ledger: UsageLedger = emptyLedger()) {
  const store = new MemoryStore<UsageLedger>(ledger);
  const cache = new MemoryResponseCache();
  return { client: new SerpApiClient(config, store, cache, fetchImpl), store, cache, config };
}
