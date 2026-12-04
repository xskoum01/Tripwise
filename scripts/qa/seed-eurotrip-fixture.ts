/**
 * QA ONLY — seeds a Eurotrip data store with itineraries planned from the
 * recorded (p4/p5) and synthetic fixture offers, through the real planner,
 * scoring and repository code. Never calls SerpApi.
 *
 * Refuses to write into the real `.data` directory:
 *   DISCOVERY_DATA_DIR=/tmp/tw-eurotrip-data npx vite-node -c vitest.config.ts scripts/qa/seed-eurotrip-fixture.ts
 */
import path from "node:path";
import { DEFAULT_EXCLUDED_ROUTES } from "@/lib/discovery/routeRelevance";
import { EurotripRepository } from "@/lib/eurotrip/repository";
import { runEurotripSearch } from "@/lib/eurotrip/search";
import { emptyEurotripState, isEurotripState, type EurotripState } from "@/lib/eurotrip/store";
import { eurotripHref } from "@/lib/eurotrip/presentation";
import { CreditBudget } from "@/lib/serpapi/budget";
import { JsonFileStore } from "@/lib/storage/jsonFileStore";
import { FixtureEdgeProvider, recordedWorld } from "@/lib/eurotrip/__tests__/fixtureProvider";

async function main() {
  const dir = process.env.DISCOVERY_DATA_DIR;
  if (!dir || path.resolve(dir) === path.resolve(".data") || path.resolve(dir).startsWith(path.resolve(".data") + path.sep)) {
    throw new Error("Set DISCOVERY_DATA_DIR to a QA copy (never the real .data).");
  }
  const repo = new EurotripRepository(new JsonFileStore<EurotripState>(path.resolve(dir, "eurotrips.json"), emptyEurotripState, isEurotripState), 72);
  const now = new Date();
  const budget = new CreditBudget(6);
  const result = await runEurotripSearch(
    { origins: ["PRG"], departureWindow: { from: "2027-03-01", to: "2027-03-31" }, latestReturn: "2027-04-12", nights: { min: 7, max: 12 }, destinations: { min: 2, max: 2 }, minNightsPerStop: 2, preferDirect: false, style: "any" },
    {
      provider: new FixtureEdgeProvider(recordedWorld(), budget),
      credits: budget,
      creditCap: 6,
      settings: { beamWidth: 2, maxOrigins: 2, minHopKm: 300, minDaysAhead: 2, excludedRoutes: DEFAULT_EXCLUDED_ROUTES },
      now,
      save: async (items) => (await repo.saveAll(items, now, 2)).map((s) => s.itinerary),
    },
  );
  for (const card of result.cards) console.log(`[qa-fixture] ${card.roles.join("+")}: ${eurotripHref(card.itinerary)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
