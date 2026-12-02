import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Minimal persistent JSON document store for a single-instance Node server.
 *
 *  - Reads tolerate a missing or corrupt file (falls back to `initial()`).
 *  - Writes are atomic (temp file + rename), so a crash never leaves half a file.
 *  - `update()` serialises read-modify-write cycles within the process.
 *
 * This fits the current project (local/personal deployment, no database).
 * A hosted multi-instance deployment needs another `DocumentStore`
 * implementation (e.g. SQLite, Postgres or a KV store) — callers depend on
 * the interface only.
 */
export interface DocumentStore<T> {
  read(): Promise<T>;
  write(value: T): Promise<void>;
  update(mutator: (current: T) => T | Promise<T>): Promise<T>;
}

export class JsonFileStore<T> implements DocumentStore<T> {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly initial: () => T,
    private readonly validate: (value: unknown) => value is T,
  ) {}

  async read(): Promise<T> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      return this.validate(parsed) ? parsed : this.initial();
    } catch {
      return this.initial();
    }
  }

  async write(value: T): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
    await rename(tmp, this.filePath);
  }

  update(mutator: (current: T) => T | Promise<T>): Promise<T> {
    const run = async () => {
      const next = await mutator(await this.read());
      await this.write(next);
      return next;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

export function dataFilePath(dataDir: string, fileName: string): string {
  // Runtime data location — excluded from build-time file tracing.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), dataDir, fileName);
}
