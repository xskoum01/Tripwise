import { randomUUID } from "node:crypto";
import { dataFilePath, JsonFileStore, type DocumentStore } from "@/lib/storage/jsonFileStore";
import { appendEvent, emptyTelemetry, isTelemetryDocument } from "./aggregate";
import type { TelemetryDocument, TelemetryEvent } from "./types";

/**
 * Server-side telemetry sink. Recording never throws and never blocks a user
 * action on failure — diagnostics must not break search. Stored next to the
 * other local data (`DISCOVERY_DATA_DIR`); a hosted deployment swaps the
 * DocumentStore implementation (same as the catalogue and the ledger).
 * Disable with TELEMETRY_ENABLED=false.
 */
export class TelemetryRecorder {
  constructor(
    private readonly store: DocumentStore<TelemetryDocument>,
    private readonly enabled = true,
  ) {}

  async record(event: TelemetryEvent): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.store.update((doc) => appendEvent(doc, event));
    } catch (error) {
      console.warn("[telemetry] not recorded:", error instanceof Error ? error.message : error);
    }
  }

  read(): Promise<TelemetryDocument> {
    return this.store.read();
  }
}

export function newEventId(): string {
  return randomUUID();
}

let singleton: TelemetryRecorder | undefined;

export function getTelemetryRecorder(): TelemetryRecorder {
  if (!singleton) {
    const store = new JsonFileStore<TelemetryDocument>(dataFilePath(process.env.DISCOVERY_DATA_DIR ?? ".data", "search-telemetry.json"), emptyTelemetry, isTelemetryDocument);
    singleton = new TelemetryRecorder(store, process.env.TELEMETRY_ENABLED !== "false");
  }
  return singleton;
}
