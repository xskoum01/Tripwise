/**
 * Weekday, time-of-day and return-deadline constraints (pure, client-safe).
 *
 * One evaluator for every place that decides whether a trip fits: search
 * results, catalogue reuse, the date optimiser and watch rules.
 *
 *  - Weekdays come from the trip dates, so they are always known.
 *  - Times come from flight segments; price-only offers (Google Travel Explore)
 *    have none → "unknown", never "met". Unknown keeps the trip visible, labelled
 *    as unverified, and never above verified trips.
 *  - The return deadline is the *arrival* home: an overnight return that lands
 *    the next day can break it.
 *  - Inferred wishes ("po práci" → 16:00) are soft: a miss only lowers the
 *    order and is explained; stated ones ("po 16:00") are strict.
 */

export type ScheduleKey = "departWeekdays" | "returnWeekdays" | "departAfter" | "returnBy" | "noNightArrival" | "latestReturn";

export type ScheduleConstraints = {
  /** Allowed departure weekdays (0 = Sunday … 6 = Saturday). */
  departWeekdays?: number[];
  /** Weekdays of the return flight; with `returnWeekdayLatest` the first such day after departure is the latest one. */
  returnWeekdays?: number[];
  returnWeekdayLatest?: boolean;
  /** Earliest local departure time of the outbound flight ("16:00"). */
  departAfter?: string;
  /** Latest local arrival time home on the return day ("23:59" = still that day). */
  returnBy?: string;
  /** No landing between 23:00 and 05:59 (either direction). */
  noNightArrival?: boolean;
  /** The whole trip incl. the arrival home must be over by this date (YYYY-MM-DD). */
  latestReturn?: string;
  /** Constraints inferred from vague wording: soft (ranking only). */
  softConstraints?: ScheduleKey[];
};

export type TripTimes = {
  departDate: string;
  returnDate: string;
  /** Local "YYYY-MM-DDTHH:MM…" of the first outbound departure / last outbound arrival, when known. */
  outboundDeparture?: string;
  outboundArrival?: string;
  inboundDeparture?: string;
  inboundArrival?: string;
};

export type CheckStatus = "met" | "unknown" | "violated";
export type ScheduleCheck = { key: ScheduleKey; status: CheckStatus; soft: boolean; note: string };
export type ScheduleVerdict = {
  /** Strict constraints only: violated beats unknown beats met. */
  status: CheckStatus;
  checks: ScheduleCheck[];
  /** Soft constraints the trip misses (explained, ranked lower). */
  softMisses: ScheduleCheck[];
};

const NIGHT_START = "23:00";
const NIGHT_END = "06:00";
export const WEEKDAY_NAMES = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
const WEEKDAY_ACC = ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"];

export function hasSchedule(c: ScheduleConstraints): boolean {
  return Boolean(c.departWeekdays?.length || c.returnWeekdays?.length || c.departAfter || c.returnBy || c.noNightArrival || c.latestReturn);
}

export function weekdayOf(date: string): number {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay();
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function timeOf(dateTime: string | undefined): string | undefined {
  const m = dateTime?.match(/[T ](\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : undefined;
}

function dateOf(dateTime: string | undefined): string | undefined {
  return dateTime && /^\d{4}-\d{2}-\d{2}/.test(dateTime) ? dateTime.slice(0, 10) : undefined;
}

const atNight = (time: string) => time >= NIGHT_START || time < NIGHT_END;

function list(days: number[]): string {
  return days.map((d) => WEEKDAY_ACC[d]).join(" nebo ");
}

/** Human description of one constraint (chips, notes). */
export function describeConstraint(key: ScheduleKey, c: ScheduleConstraints): string {
  switch (key) {
    case "departWeekdays":
      return `odlet ${list(c.departWeekdays ?? [])}`;
    case "returnWeekdays":
      return `${c.returnWeekdayLatest ? "návrat nejpozději" : "návrat"} ${list(c.returnWeekdays ?? [])}`;
    case "departAfter":
      return `odlet po ${c.departAfter}`;
    case "returnBy":
      return c.returnBy === "23:59" ? "přílet domů ještě týž den" : `přílet domů do ${c.returnBy}`;
    case "noNightArrival":
      return "bez nočního příletu (23–6 h)";
    case "latestReturn":
      return `doma nejpozději ${formatDay(c.latestReturn ?? "")}`;
  }
}

function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return y ? `${d}. ${m}. ${y}` : date;
}

function check(key: ScheduleKey, trip: TripTimes, c: ScheduleConstraints): CheckStatus {
  switch (key) {
    case "departWeekdays":
      return c.departWeekdays!.includes(weekdayOf(trip.departDate)) ? "met" : "violated";
    case "returnWeekdays": {
      const days = c.returnWeekdays!;
      if (!c.returnWeekdayLatest) return days.includes(weekdayOf(trip.returnDate)) ? "met" : "violated";
      // "Nejpozději v neděli": back on or before the first such weekday after departure.
      const dw = weekdayOf(trip.departDate);
      const latest = Math.min(...days.map((d) => (d - dw + 7) % 7 || 7));
      return trip.returnDate <= addDays(trip.departDate, latest) ? "met" : "violated";
    }
    case "departAfter": {
      const t = timeOf(trip.outboundDeparture);
      return t === undefined ? "unknown" : t >= c.departAfter! ? "met" : "violated";
    }
    case "returnBy": {
      const t = timeOf(trip.inboundArrival);
      const d = dateOf(trip.inboundArrival);
      if (t === undefined || d === undefined) return "unknown";
      if (d > trip.returnDate) return "violated"; // landed after midnight
      return t <= c.returnBy! ? "met" : "violated";
    }
    case "noNightArrival": {
      const times = [timeOf(trip.outboundArrival), timeOf(trip.inboundArrival)];
      if (times.some((t) => t !== undefined && atNight(t))) return "violated";
      return times.every((t) => t !== undefined) ? "met" : "unknown";
    }
    case "latestReturn": {
      const deadline = c.latestReturn!;
      const arrival = dateOf(trip.inboundArrival);
      if (arrival) return arrival <= deadline ? "met" : "violated";
      if (trip.returnDate > deadline) return "violated";
      // Times unknown: a return the day before the deadline lands in time even overnight.
      return addDays(trip.returnDate, 1) <= deadline ? "met" : "unknown";
    }
  }
}

const KEYS: ScheduleKey[] = ["departWeekdays", "returnWeekdays", "departAfter", "returnBy", "noNightArrival", "latestReturn"];

function active(key: ScheduleKey, c: ScheduleConstraints): boolean {
  switch (key) {
    case "departWeekdays":
      return Boolean(c.departWeekdays?.length);
    case "returnWeekdays":
      return Boolean(c.returnWeekdays?.length);
    default:
      return Boolean(c[key]);
  }
}

export function checkSchedule(trip: TripTimes, c: ScheduleConstraints): ScheduleVerdict {
  const soft = new Set(c.softConstraints ?? []);
  const checks: ScheduleCheck[] = KEYS.filter((key) => active(key, c)).map((key) => {
    const status = check(key, trip, c);
    const label = describeConstraint(key, c);
    const note = status === "met" ? label : status === "unknown" ? `${label}: časy letu zatím neznáme — ověř u aerolinky` : `nesplňuje: ${label}`;
    return { key, status, soft: soft.has(key), note };
  });
  const strict = checks.filter((x) => !x.soft);
  const status: CheckStatus = strict.some((x) => x.status === "violated") ? "violated" : strict.some((x) => x.status === "unknown") ? "unknown" : "met";
  return { status, checks, softMisses: checks.filter((x) => x.soft && x.status !== "met") };
}

/** Rank key: verified fits first, then unknown, then soft misses (lower is better). */
export function scheduleRank(verdict: ScheduleVerdict): number {
  return (verdict.status === "unknown" ? 1 : 0) + (verdict.softMisses.length > 0 ? 2 : 0);
}

type SegmentLike = { departureDateTime: string; arrivalDateTime: string };

export function tripTimesFrom(trip: { departDate: string; returnDate: string; outbound?: SegmentLike[]; inbound?: SegmentLike[] }): TripTimes {
  const out = trip.outbound ?? [];
  const back = trip.inbound ?? [];
  return {
    departDate: trip.departDate,
    returnDate: trip.returnDate,
    outboundDeparture: out[0]?.departureDateTime,
    outboundArrival: out.at(-1)?.arrivalDateTime,
    inboundDeparture: back[0]?.departureDateTime,
    inboundArrival: back.at(-1)?.arrivalDateTime,
  };
}

/**
 * The latest departure date a trip of at least `minNights` can have and still be
 * home by `latestReturn` (provider planning: never ask for departures that cannot fit).
 */
export function latestDepartureFor(latestReturn: string, minNights: number | undefined): string {
  return addDays(latestReturn, -Math.max(1, minNights ?? 1));
}

/** Fields owned by the schedule constraints (chip removal clears all of them). */
export const SCHEDULE_FIELDS = ["departWeekdays", "returnWeekdays", "returnWeekdayLatest", "departAfter", "returnBy", "noNightArrival", "softConstraints"] as const;
