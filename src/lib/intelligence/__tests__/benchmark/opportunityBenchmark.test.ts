import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { datesForDestination } from "@/lib/discovery/browse";
import { activeOffers, priceChangeSinceFirstSeen } from "@/lib/discovery/catalogue";
import { withCurrentDisplay } from "@/lib/discovery/offerFactory";
import type { CatalogueState } from "@/lib/discovery/types";
import { priceInsightsFor } from "@/lib/intelligence/priceEvidence";
import { tripAlternatives } from "@/lib/intelligence/tripAlternatives";
import { NOW } from "../offerBuilder";
import { ALTERNATIVE_CASES, PRICE_CASES, type PriceCase } from "./opportunityCases";

/**
 * Opportunity benchmark (offline, zero provider requests). Compares the
 * original behaviour with the Phase 3 intelligence on identical data:
 *   - price: the original made no relative judgement (no label; the only
 *     price signal was "cheapest" and priceChangeSinceFirstSeen);
 *   - alternatives: the original trip detail suggested none.
 * Set BENCHMARK_OUT=<file> for the full per-case report.
 */

function evaluatePrice() {
  return PRICE_CASES.map((c) => {
    const insights = priceInsightsFor([c.target], [c.target, ...c.pool], NOW)[c.target.id] ?? [];
    const got: PriceCase["expect"] = insights.at(0)?.kind ?? "none";
    // Original: no label at all; a negative "change since first seen" would have read as a price drop.
    const naiveDrop = (priceChangeSinceFirstSeen(c.target) ?? 0) < 0;
    return { id: c.id, heldOut: Boolean(c.heldOut), expect: c.expect, got, correct: got === c.expect, originalCorrect: c.expect === "none" && !naiveDrop, falseClaim: c.expect === "none" && got !== "none", naiveFalseDrop: c.expect === "none" && naiveDrop };
  });
}

function evaluateAlternatives() {
  return ALTERNATIVE_CASES.map((c) => {
    const kinds = tripAlternatives(c.selected, c.candidates, { allowedOrigins: c.allowedOrigins }).map((alt) => alt.kind);
    const missing = c.expect.filter((k) => !kinds.includes(k));
    const forbidden = (c.forbid ?? []).filter((k) => kinds.includes(k));
    return { id: c.id, dataset: c.dataset, heldOut: Boolean(c.heldOut), got: kinds, correct: missing.length === 0 && forbidden.length === 0, originalCorrect: c.expect.length === 0, missing, forbidden };
  });
}

/** The real catalogue captured on 2026-12-04 (same fixture as the catalogue benchmark). */
function evaluateRealCatalogue() {
  const fixture = JSON.parse(readFileSync(path.resolve(__dirname, "../../../discovery/__tests__/fixtures/catalogue-2026-12-04.json"), "utf8")) as CatalogueState;
  const now = new Date("2026-12-04T12:00:00Z");
  const pool = fixture.offers.map(withCurrentDisplay);
  const active = activeOffers({ version: 1, offers: pool }, now);
  const insights = priceInsightsFor(active, pool, now);
  const kinds: Record<string, number> = {};
  let withAlternative = 0;
  for (const offer of active) {
    const dates = datesForDestination(active.filter((o) => o.city === offer.city && o.country === offer.country), offer);
    const alts = tripAlternatives(offer, dates, { allowedOrigins: ["PRG", "VIE"] });
    if (alts.length > 0) withAlternative += 1;
    for (const alt of alts) kinds[alt.kind] = (kinds[alt.kind] ?? 0) + 1;
  }
  return { active: active.length, priceLabels: Object.keys(insights).length, offersWithAlternative: withAlternative, alternativeKinds: kinds };
}

const rate = (rows: Array<{ correct: boolean }>) => (rows.length === 0 ? 1 : rows.filter((r) => r.correct).length / rows.length);

describe("opportunity benchmark", () => {
  const price = evaluatePrice();
  const alternatives = evaluateAlternatives();
  const real = evaluateRealCatalogue();
  const report = {
    realCatalogue: real,
    price: {
      cases: price.length,
      correct: rate(price),
      originalCorrect: price.filter((r) => r.originalCorrect).length / price.length,
      falseClaims: price.filter((r) => r.falseClaim).map((r) => r.id),
      originalFalseDrops: price.filter((r) => r.naiveFalseDrop).map((r) => r.id),
      heldOutCorrect: rate(price.filter((r) => r.heldOut)),
      rows: price,
    },
    alternatives: {
      cases: alternatives.length,
      correct: rate(alternatives),
      originalCorrect: alternatives.filter((r) => r.originalCorrect).length / alternatives.length,
      heldOutCorrect: rate(alternatives.filter((r) => r.heldOut)),
      rows: alternatives,
    },
  };

  it("reports", () => {
    if (process.env.BENCHMARK_OUT) writeFileSync(process.env.BENCHMARK_OUT, JSON.stringify(report, null, 2));
    expect(report.price.cases).toBeGreaterThanOrEqual(15);
  });

  it("real catalogue: labels only where evidence exists; alternatives coverage does not regress", () => {
    // 2026-12-04: no route has ≥ 5 comparable dates (max 2 others per route × stay × product) → 0 labels is the honest result.
    expect(real.priceLabels).toBe(REAL_GATE.priceLabels);
    expect(real.offersWithAlternative).toBeGreaterThanOrEqual(REAL_GATE.minOffersWithAlternative);
  });

  it("never makes a price claim the evidence does not support (false deal labels)", () => {
    expect(report.price.falseClaims).toEqual([]);
  });

  it.each(price)("price case $id", (row) => {
    expect(row.got).toBe(row.expect);
  });

  it.each(alternatives)("alternative case $id ($dataset)", (row) => {
    expect({ missing: row.missing, forbidden: row.forbidden }).toEqual({ missing: [], forbidden: [] });
  });
});

/** Original implementation: 0 labels, 0 offers with alternatives. Raise only with evidence; never lower to pass. */
const REAL_GATE = { priceLabels: 0, minOffersWithAlternative: 13 };
