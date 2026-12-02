import { dataFilePath, JsonFileStore, type DocumentStore } from "@/lib/storage/jsonFileStore";
import { emptyCatalogue } from "./catalogue";
import { getDiscoveryConfig } from "./config";
import type { CatalogueState } from "./types";

export type CatalogueRepository = DocumentStore<CatalogueState>;

function isCatalogueState(value: unknown): value is CatalogueState {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  return obj.version === 1 && Array.isArray(obj.offers);
}

let singleton: CatalogueRepository | undefined;

/** Process-wide repository so that the in-process write queue is shared. */
export function getCatalogueRepository(): CatalogueRepository {
  if (!singleton) {
    const { dataDir } = getDiscoveryConfig();
    singleton = new JsonFileStore<CatalogueState>(dataFilePath(dataDir, "discovery-catalogue.json"), emptyCatalogue, isCatalogueState);
  }
  return singleton;
}
