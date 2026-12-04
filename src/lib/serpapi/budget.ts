import type { SerpApiCategory, SerpApiConfig } from "./config";

/**
 * Credit ledger and budget rules (pure). Persistence lives in usageStore.ts.
 *
 * Every successful, non-cached SerpApi search counts as 1 credit (SerpApi's
 * own rule; errored and SerpApi-cached searches are free, so the ledger may
 * slightly over-count — the free Account API snapshot reconciles the global
 * remainder).
 */

export type AccountSnapshot = {
  fetchedAt: string;
  planName?: string;
  searchesPerMonth?: number;
  totalSearchesLeft?: number;
  thisMonthUsage?: number;
  thisHourSearches?: number;
  rateLimitPerHour?: number;
  renewalDate?: string;
};

export type LedgerEntry = { at: string; engine: string; category: SerpApiCategory; charged: number; fromCache: boolean; ok: boolean; ms: number; note?: string };

export type UsageLedger = {
  version: 1;
  months: Record<string, { byCategory: Record<SerpApiCategory, number>; byDay: Record<string, number> }>;
  recent: LedgerEntry[];
  account?: AccountSnapshot;
};

export const CATEGORIES: SerpApiCategory[] = ["discovery", "interactive", "accommodation", "testing"];
const ACCOUNT_FRESH_MS = 60 * 60 * 1000;

export function emptyLedger(): UsageLedger {
  return { version: 1, months: {}, recent: [] };
}

export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export function dayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function monthOf(ledger: UsageLedger, now: Date) {
  return ledger.months[monthKey(now)] ?? { byCategory: { discovery: 0, interactive: 0, accommodation: 0, testing: 0 }, byDay: {} };
}

export type BudgetSummary = {
  month: string;
  usedThisMonth: number;
  usedToday: number;
  usedLastHour: number;
  byCategory: Record<SerpApiCategory, { used: number; allocation: number }>;
  /** Remaining according to Tripwise's own monthly limit. */
  remainingByLedger: number;
  /** Remaining according to the SerpApi Account API (if a fresh snapshot exists). */
  remainingByAccount?: number;
  remaining: number;
  reserve: number;
  dailyLimit: number;
  account?: AccountSnapshot;
};

/**
 * Paid requests already sent but not yet recorded in the ledger (in flight).
 * They count as spent for every limit, so concurrent requests can never pass
 * the same check for the last credit.
 */
export type PendingCredits = { total: number; byCategory: Partial<Record<SerpApiCategory, number>> };

export const NO_PENDING: PendingCredits = { total: 0, byCategory: {} };

export function summarizeBudget(ledger: UsageLedger, config: SerpApiConfig, now: Date, pending: PendingCredits = NO_PENDING): BudgetSummary {
  const month = monthOf(ledger, now);
  const usedThisMonth = CATEGORIES.reduce((sum, c) => sum + (month.byCategory[c] ?? 0), 0) + pending.total;
  const usedToday = (month.byDay[dayKey(now)] ?? 0) + pending.total;
  const hourAgo = now.getTime() - 60 * 60 * 1000;
  const usedLastHour = ledger.recent.filter((e) => e.charged > 0 && new Date(e.at).getTime() >= hourAgo).reduce((s, e) => s + e.charged, 0) + pending.total;
  const remainingByLedger = Math.max(0, config.monthlyLimit - usedThisMonth);
  const accountFresh = ledger.account && now.getTime() - new Date(ledger.account.fetchedAt).getTime() < ACCOUNT_FRESH_MS;
  const accountLeft = accountFresh ? ledger.account?.totalSearchesLeft : undefined;
  const remainingByAccount = accountLeft !== undefined ? Math.max(0, accountLeft - pending.total) : undefined;
  const remaining = remainingByAccount !== undefined ? Math.min(remainingByLedger, remainingByAccount) : remainingByLedger;

  return {
    month: monthKey(now),
    usedThisMonth,
    usedToday,
    usedLastHour,
    byCategory: Object.fromEntries(CATEGORIES.map((c) => [c, { used: (month.byCategory[c] ?? 0) + (pending.byCategory[c] ?? 0), allocation: config.allocations[c] }])) as BudgetSummary["byCategory"],
    remainingByLedger,
    remainingByAccount,
    remaining,
    reserve: config.reserveCredits,
    dailyLimit: config.dailyLimit,
    account: ledger.account,
  };
}

export type BudgetDecision = { allowed: true; borrowed: boolean } | { allowed: false; reason: string };

/**
 * Decides whether one more paid search may be sent.
 *  - global remainder must stay above the reserve (testing may use the reserve)
 *  - daily and hourly limits
 *  - category allocation; manual actions may borrow unused allocation of other categories
 */
export function checkBudget(ledger: UsageLedger, config: SerpApiConfig, category: SerpApiCategory, now: Date, options: { manual?: boolean; pending?: PendingCredits } = {}): BudgetDecision {
  const s = summarizeBudget(ledger, config, now, options.pending);
  if (s.remaining <= 0) return { allowed: false, reason: "Měsíční kvóta SerpApi je vyčerpaná." };
  if (category !== "testing" && s.remaining <= config.reserveCredits) {
    return { allowed: false, reason: `Zbývá jen rezerva ${s.remaining} kreditů — běžné dotazy jsou pozastavené do obnovy kvóty.` };
  }
  if (s.usedToday >= config.dailyLimit) return { allowed: false, reason: `Denní limit dotazů na SerpApi (${config.dailyLimit}) je vyčerpaný.` };
  if (s.usedLastHour >= config.hourlyLimit) return { allowed: false, reason: `Hodinový limit dotazů na SerpApi (${config.hourlyLimit}) je vyčerpaný.` };

  const cat = s.byCategory[category];
  if (cat.used < cat.allocation) return { allowed: true, borrowed: false };
  if (options.manual) {
    const unusedElsewhere = CATEGORIES.filter((c) => c !== category && c !== "testing").reduce((sum, c) => sum + Math.max(0, s.byCategory[c].allocation - s.byCategory[c].used), 0);
    if (unusedElsewhere > 0) return { allowed: true, borrowed: true };
  }
  return { allowed: false, reason: `Rozpočet kategorie „${categoryLabel(category)}“ (${cat.allocation} kreditů/měsíc) je vyčerpaný.` };
}

export function categoryLabel(category: SerpApiCategory): string {
  return { discovery: "objevování", interactive: "vyhledávání", accommodation: "ubytování", testing: "testy a rezerva" }[category];
}

export function recordUsage(ledger: UsageLedger, entry: LedgerEntry, now: Date): UsageLedger {
  const key = monthKey(now);
  const month = monthOf(ledger, now);
  const day = dayKey(now);
  const nextMonth = {
    byCategory: { ...month.byCategory, [entry.category]: (month.byCategory[entry.category] ?? 0) + entry.charged },
    byDay: { ...month.byDay, [day]: (month.byDay[day] ?? 0) + entry.charged },
  };
  return { ...ledger, months: { ...ledger.months, [key]: nextMonth }, recent: [entry, ...ledger.recent].slice(0, 60) };
}

/**
 * Caps the credits of one user action (a search, a scan, a detail refresh).
 *
 * Requests reserve a credit *before* they are sent (`tryReserve`, synchronous,
 * so two concurrent requests can never both take the last credit) and settle it
 * afterwards: `commit` when SerpApi charges, `release` when it provably does
 * not (errored search, network failure before the request reached SerpApi).
 * `used` counts committed credits, `remaining` also subtracts open reservations.
 */
export class CreditBudget {
  private spent = 0;
  private reserved = 0;
  private hits = 0;
  private sent = 0;
  constructor(readonly maxCredits: number) {}
  /** Responses this action got from Tripwise's cache or a shared in-flight request (free). */
  get cacheHits(): number {
    return this.hits;
  }
  /** Requests this action actually sent to SerpApi (charged or not). */
  get requests(): number {
    return this.sent;
  }
  noteCacheHit(): void {
    this.hits += 1;
  }
  noteRequest(): void {
    this.sent += 1;
  }
  get used(): number {
    return this.spent;
  }
  /** Reservations not settled yet (requests in flight). */
  get pending(): number {
    return this.reserved;
  }
  get remaining(): number {
    return Math.max(0, this.maxCredits - this.spent - this.reserved);
  }
  canSpend(): boolean {
    return this.remaining > 0;
  }
  /** Takes one credit for a request about to be sent; false when the cap is reached. */
  tryReserve(): boolean {
    if (!this.canSpend()) return false;
    this.reserved += 1;
    return true;
  }
  /** The reserved request was charged (`credits` normally 1). */
  commit(credits = 1): void {
    this.reserved = Math.max(0, this.reserved - 1);
    this.spent += credits;
  }
  /** The reserved request was not charged. */
  release(): void {
    this.reserved = Math.max(0, this.reserved - 1);
  }
  /** Direct charge without a reservation (kept for callers that settle afterwards). */
  spend(credits: number): void {
    this.spent += credits;
  }
}
