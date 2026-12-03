import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Local response cache for SerpApi searches. Keys are derived from the request
 * parameters WITHOUT the API key. One file per entry keeps writes small.
 * Retention follows the configured TTL (see docs/SERPAPI.md for the open
 * question about long-term storage under the provider terms).
 */
export type CachedResponse = { storedAt: string; expiresAt: string; engine: string; data: unknown };

export interface ResponseCache {
  get(key: string): Promise<CachedResponse | undefined>;
  set(key: string, value: CachedResponse): Promise<void>;
  count(): Promise<number>;
}

export function cacheKeyFor(params: Record<string, string>): string {
  const canonical = Object.keys(params)
    .filter((k) => k !== "api_key")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 40);
}

export class FileResponseCache implements ResponseCache {
  constructor(private readonly dir: string, private readonly maxEntries = 300) {}

  private file(key: string) {
    return path.join(this.dir, `${key}.json`);
  }

  async get(key: string): Promise<CachedResponse | undefined> {
    try {
      const entry = JSON.parse(await readFile(this.file(key), "utf8")) as CachedResponse;
      if (new Date(entry.expiresAt).getTime() <= Date.now()) return undefined;
      return entry;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: CachedResponse): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.file(key), JSON.stringify(value), "utf8");
    await this.prune();
  }

  async count(): Promise<number> {
    try {
      return (await readdir(this.dir)).filter((f) => f.endsWith(".json")).length;
    } catch {
      return 0;
    }
  }

  private async prune() {
    try {
      const files = (await readdir(this.dir)).filter((f) => f.endsWith(".json"));
      const now = Date.now();
      const entries = await Promise.all(
        files.map(async (f) => {
          try {
            const e = JSON.parse(await readFile(path.join(this.dir, f), "utf8")) as CachedResponse;
            return { f, expires: new Date(e.expiresAt).getTime(), stored: new Date(e.storedAt).getTime() };
          } catch {
            return { f, expires: 0, stored: 0 };
          }
        }),
      );
      const expired = entries.filter((e) => e.expires <= now);
      const live = entries.filter((e) => e.expires > now).sort((a, b) => b.stored - a.stored);
      const toDelete = [...expired, ...live.slice(this.maxEntries)];
      await Promise.all(toDelete.map((e) => rm(path.join(this.dir, e.f), { force: true })));
    } catch {
      // best effort
    }
  }
}

export class MemoryResponseCache implements ResponseCache {
  private readonly map = new Map<string, CachedResponse>();
  async get(key: string) {
    const e = this.map.get(key);
    return e && new Date(e.expiresAt).getTime() > Date.now() ? e : undefined;
  }
  async set(key: string, value: CachedResponse) {
    this.map.set(key, value);
  }
  async count() {
    return this.map.size;
  }
}
