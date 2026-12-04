/** Calendar-date helpers for YYYY-MM-DD strings (UTC arithmetic, no time zones). Pure and client-safe. */

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / DAY_MS);
}

export function todayIso(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

export function minDate(a: string, b: string): string {
  return a < b ? a : b;
}

export function inWindow(date: string, window: { from: string; to: string }): boolean {
  return date >= window.from && date <= window.to;
}

/** "YYYY-MM" months touched by a window, in order. */
export function monthsCovering(window: { from: string; to: string }): string[] {
  const months: string[] = [];
  let cursor = `${window.from.slice(0, 7)}-01`;
  while (cursor.slice(0, 7) <= window.to.slice(0, 7)) {
    months.push(cursor.slice(0, 7));
    const [y, m] = cursor.split("-").map(Number);
    cursor = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return months;
}

/** Last day of a "YYYY-MM" month. */
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Days of `window` that fall into `month`. */
export function overlapDays(window: { from: string; to: string }, month: string): number {
  const from = maxDate(window.from, `${month}-01`);
  const to = minDate(window.to, monthEnd(month));
  return to < from ? 0 : daysBetween(from, to) + 1;
}

/** The same day `months` calendar months later (clamped to the end of a shorter month). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const month = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  const end = monthEnd(month);
  const day = `${month}-${String(d).padStart(2, "0")}`;
  return day > end ? end : day;
}
