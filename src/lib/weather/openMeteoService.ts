import { getServerEnv } from "@/lib/config/env";
import { getDestinationCoordinates } from "@/lib/destinations/profiles";
import { destinationCoords } from "@/lib/search/destinations";
import type { ItineraryOption, WeatherConfidence } from "@/lib/search/types";

// ---------------------------------------------------------------------------
// Weather enrichment (Open-Meteo, free, no API key)
//
//   ≤ 14 days before departure → live forecast             (confidence "forecast")
//   15 – 365 days              → average of the same dates in the previous
//                                 HISTORY_YEARS years from the ERA5 archive
//                                 (confidence "climate" — long-term average,
//                                 never presented as a forecast)
//   archive failure            → single climate-model run (legacy fallback)
//
// Results are cached in memory per destination + dates so that repeated
// discovery scans and searches do not hit Open-Meteo for the same trip twice.
// ---------------------------------------------------------------------------

const HISTORY_YEARS = 3;
const REQUEST_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RAINY_DAY_THRESHOLD_MM = 1;

type WeatherSummary = {
  avgMaxTempC: number;
  avgMinTempC?: number;
  avgPrecipMm?: number;
  sunshineHoursPerDay?: number;
  rainyDays?: number;
  confidence: Exclude<WeatherConfidence, "unknown">;
  sampleYears?: number;
};

type DailySeries = {
  time?: string[];
  temperature_2m_max?: Array<number | null>;
  temperature_2m_min?: Array<number | null>;
  precipitation_sum?: Array<number | null>;
  sunshine_duration?: Array<number | null>;
};

const cache = new Map<string, { at: number; value: WeatherSummary | null }>();

function getDaysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function numbers(values: Array<number | null> | undefined): number[] {
  return (values ?? []).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

function average(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

// Open-Meteo rate-limits bursts; searches enrich many results at once, so
// requests are limited to a few in flight and retried once after a pause.
const MAX_CONCURRENT_REQUESTS = 4;
let inFlight = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_CONCURRENT_REQUESTS) await new Promise<void>((resolve) => waiting.push(resolve));
  inFlight += 1;
  try {
    return await task();
  } finally {
    inFlight -= 1;
    waiting.shift()?.();
  }
}

async function fetchDaily(url: URL, attempt = 1): Promise<DailySeries> {
  try {
    return await withSlot(() => fetchDailyOnce(url));
  } catch (error) {
    if (attempt >= 2) throw error;
    await new Promise((resolve) => setTimeout(resolve, 800));
    return fetchDaily(url, attempt + 1);
  }
}

async function fetchDailyOnce(url: URL): Promise<DailySeries> {
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const data = (await res.json()) as { daily?: DailySeries };
  if (!data.daily || numbers(data.daily.temperature_2m_max).length === 0) {
    throw new Error("Open-Meteo returned no daily data");
  }
  return data.daily;
}

function summarize(daily: DailySeries, indexes: number[] | undefined, confidence: WeatherSummary["confidence"], sampleYears?: number, tripDays?: number): WeatherSummary {
  const pick = (values: Array<number | null> | undefined) =>
    numbers(indexes ? indexes.map((i) => values?.[i] ?? null) : values);

  const maxes = pick(daily.temperature_2m_max);
  const mins = pick(daily.temperature_2m_min);
  const precip = pick(daily.precipitation_sum);
  const sunshine = pick(daily.sunshine_duration);
  const rainyShare = precip.length > 0 ? precip.filter((p) => p >= RAINY_DAY_THRESHOLD_MM).length / precip.length : undefined;
  const days = tripDays ?? (indexes ? Math.round(indexes.length / Math.max(1, sampleYears ?? 1)) : maxes.length);

  return {
    avgMaxTempC: average(maxes) ?? 0,
    avgMinTempC: average(mins),
    avgPrecipMm: average(precip),
    sunshineHoursPerDay: sunshine.length > 0 ? (average(sunshine) ?? 0) / 3600 : undefined,
    rainyDays: rainyShare !== undefined ? Math.round(rainyShare * days) : undefined,
    confidence,
    sampleYears,
  };
}

async function fetchForecast(lat: number, lng: number, startDate: string, endDate: string): Promise<WeatherSummary> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration");
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("timezone", "auto");
  return summarize(await fetchDaily(url), undefined, "forecast");
}

function shiftYear(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split("-");
  // 29 February does not exist every year — use 28 February instead.
  const day = m === "02" && d === "29" ? "28" : d;
  return `${Number(y) + years}-${m}-${day}`;
}

function monthDay(isoDate: string): string {
  return isoDate.slice(5, 10);
}

/** Average of the same calendar days over the previous HISTORY_YEARS years (ERA5 archive). */
async function fetchHistoricalAverage(lat: number, lng: number, startDate: string, endDate: string): Promise<WeatherSummary> {
  const currentYear = new Date().getFullYear();
  const tripYear = Number(startDate.slice(0, 4));
  // The archive lags ~5 days behind today, so use only fully past years.
  const lastFullYear = Math.min(currentYear - 1, tripYear - 1);
  const offset = lastFullYear - tripYear;
  const rangeStart = shiftYear(startDate, offset - (HISTORY_YEARS - 1));
  const rangeEnd = shiftYear(endDate, offset);

  const url = new URL("https://archive-api.open-meteo.com/v1/archive");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration");
  url.searchParams.set("start_date", rangeStart);
  url.searchParams.set("end_date", rangeEnd);
  url.searchParams.set("timezone", "auto");
  const daily = await fetchDaily(url);

  const from = monthDay(startDate);
  const to = monthDay(endDate);
  const wrapsYear = to < from;
  const indexes = (daily.time ?? [])
    .map((day, index) => ({ md: monthDay(day), index }))
    .filter(({ md }) => (wrapsYear ? md >= from || md <= to : md >= from && md <= to))
    .map(({ index }) => index);

  if (indexes.length === 0) throw new Error("No matching historical days");
  const tripDays = Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000) + 1);
  return summarize(daily, indexes, "climate", HISTORY_YEARS, tripDays);
}

/** Legacy fallback: single climate-model simulation for the trip dates. */
async function fetchClimateModel(lat: number, lng: number, startDate: string, endDate: string): Promise<WeatherSummary> {
  const url = new URL("https://climate-api.open-meteo.com/v1/climate");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum");
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("models", "EC_Earth3P_HR");
  return summarize(await fetchDaily(url), undefined, "climate");
}

async function resolveWeather(code: string, lat: number, lng: number, departDate: string, returnDate: string): Promise<WeatherSummary | null> {
  const key = `${code}|${departDate}|${returnDate}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const daysUntil = getDaysUntil(departDate);
  let value: WeatherSummary | null = null;
  try {
    if (daysUntil <= 14) {
      value = await fetchForecast(lat, lng, departDate, returnDate);
    } else if (daysUntil <= 365) {
      try {
        value = await fetchHistoricalAverage(lat, lng, departDate, returnDate);
      } catch {
        value = await fetchClimateModel(lat, lng, departDate, returnDate);
      }
    }
  } catch {
    value = null;
  }

  // Failed lookups are cached briefly too, so a flaky API does not stall every scan.
  cache.set(key, { at: value ? Date.now() : Date.now() - CACHE_TTL_MS + 5 * 60 * 1000, value });
  return value;
}

function coordinatesFor(code: string) {
  return getDestinationCoordinates(code) ?? destinationCoords[code];
}

export async function enrichWeather(option: ItineraryOption): Promise<ItineraryOption> {
  const env = getServerEnv();
  if (!env.openMeteoEnabled) {
    return { ...option, weatherConfidence: option.weatherConfidence ?? "unknown" };
  }

  const coords = coordinatesFor(option.destinationAirportCode);
  if (!coords) {
    return { ...option, weatherConfidence: "unknown" };
  }

  const summary = await resolveWeather(option.destinationAirportCode, coords.lat, coords.lng, option.dates.depart, option.dates.return);
  if (!summary) {
    return { ...option, weatherConfidence: option.weatherConfidence ?? "unknown" };
  }

  const warnings = [...(option.warnings ?? [])];
  if (summary.confidence === "forecast" && (summary.avgPrecipMm ?? 0) > 5) {
    warnings.push("Vyšší srážkový úhrn v tomto termínu.");
  }

  return {
    ...option,
    expectedTemperatureC: Math.round(summary.avgMaxTempC),
    ...(summary.avgMinTempC !== undefined ? { expectedMinTemperatureC: Math.round(summary.avgMinTempC) } : {}),
    ...(summary.avgPrecipMm !== undefined ? { expectedPrecipitationMmPerDay: Math.round(summary.avgPrecipMm * 10) / 10 } : {}),
    ...(summary.sunshineHoursPerDay !== undefined ? { expectedSunshineHoursPerDay: Math.round(summary.sunshineHoursPerDay * 10) / 10 } : {}),
    ...(summary.rainyDays !== undefined ? { expectedRainyDays: summary.rainyDays } : {}),
    ...(summary.sampleYears !== undefined ? { weatherSampleYears: summary.sampleYears } : {}),
    weatherConfidence: summary.confidence,
    warnings: warnings.length > 0 ? warnings : option.warnings,
  };
}
