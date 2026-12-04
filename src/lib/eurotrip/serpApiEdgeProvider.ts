import type { CreditBudget } from "@/lib/serpapi/budget";
import type { SerpApiClient, SerpApiSearchOptions } from "@/lib/serpapi/client";
import type { SerpApiConfig } from "@/lib/serpapi/config";
import { calendarOneWay, exploreOneWay } from "@/lib/serpapi/oneWayService";
import { inWindow } from "./dates";
import type { EdgeBatch, EdgeProvider, EdgeQuery, RouteQuery } from "./routePlanner";

/**
 * EdgeProvider backed by SerpApi (server only). Every call goes through the
 * shared client with the per-search CreditBudget, so the planner can never
 * spend more than the cap — and the global reserve, daily and category limits
 * of the ledger apply as for any other search.
 *
 * Explore asks for an exact day when the planner has a preferred date (onward
 * legs: balanced stays), otherwise for the cheapest day of the window's month.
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
    const when = query.preferredDate ? { date: query.preferredDate } : { month: query.window.from.slice(0, 7) };
    const res = await exploreOneWay(this.client, this.config, { from: query.from, when, ...this.context }, this.options);
    return { ...res, legs: res.legs.filter((leg) => inWindow(leg.date, query.window)) };
  }

  async routeFares(query: RouteQuery): Promise<EdgeBatch> {
    const res = await calendarOneWay(this.client, this.config, { from: query.from, to: query.to, window: query.window, now: this.context.now, minDate: this.context.minDate }, this.options);
    return { ...res, legs: res.legs.filter((leg) => inWindow(leg.date, query.window)) };
  }
}
