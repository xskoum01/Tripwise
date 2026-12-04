import type { CreditBudget } from "@/lib/serpapi/budget";
import type { SerpApiClient, SerpApiSearchOptions } from "@/lib/serpapi/client";
import type { SerpApiConfig } from "@/lib/serpapi/config";
import { calendarOneWay, exploreOneWay, exploreOneWayParams } from "@/lib/serpapi/oneWayService";
import { inWindow } from "./dates";
import type { EdgeBatch, EdgeProvider, EdgeQuery, RouteQuery } from "./routePlanner";

/**
 * Explore one-way is always asked for a month, never an exact day: live
 * validation (2026-12-04) returned "Empty results" for BGY with
 * `outbound_date=2027-03-05`, while the same airport with `month=3` returned
 * 45 priced destinations (8 inside the 3–9 March window). The month is the one
 * of the preferred date (onward legs) or of the window start; the provider
 * then keeps only legs inside the window.
 */
export function exploreWhenFor(query: Pick<EdgeQuery, "preferredDate" | "window">): { month: string } {
  return { month: (query.preferredDate ?? query.window.from).slice(0, 7) };
}

/**
 * EdgeProvider backed by SerpApi (server only). Every call goes through the
 * shared client with the per-search CreditBudget, so the planner can never
 * spend more than the cap — and the global reserve, daily and category limits
 * of the ledger apply as for any other search.
 *
 * Explore asks for the month of the planner's preferred date (onward legs) or
 * of the window (first leg) — see `exploreWhenFor` — and the legs are then
 * filtered to the window.
 */
export class SerpApiEdgeProvider implements EdgeProvider {
  private readonly options: SerpApiSearchOptions;

  constructor(
    private readonly client: SerpApiClient,
    private readonly config: SerpApiConfig,
    budget: CreditBudget,
    private readonly context: { now: Date; minDate: string; maxLegMinutes: number },
  ) {
    // An explicit user action: may borrow unused allocation of other categories (same as a search).
    this.options = { category: "interactive", manual: true, budget };
  }

  async explore(query: EdgeQuery): Promise<EdgeBatch> {
    const when = exploreWhenFor(query);
    const res = await exploreOneWay(this.client, this.config, { from: query.from, when, ...this.context }, this.options);
    return { ...res, legs: res.legs.filter((leg) => inWindow(leg.date, query.window)) };
  }

  /** Free check (no request, no credit): is this overview in Tripwise's response cache? */
  async isExploreCached(query: EdgeQuery): Promise<boolean> {
    return (await this.client.peekCache(exploreOneWayParams(query.from, exploreWhenFor(query)))) !== undefined;
  }

  async routeFares(query: RouteQuery): Promise<EdgeBatch> {
    const res = await calendarOneWay(this.client, this.config, { from: query.from, to: query.to, window: query.window, now: this.context.now, minDate: this.context.minDate }, this.options);
    return { ...res, legs: res.legs.filter((leg) => inWindow(leg.date, query.window)) };
  }
}
