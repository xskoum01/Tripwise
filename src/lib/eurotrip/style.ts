import { getDestinationProfile } from "@/lib/destinations/profiles";
import type { EurotripStyle } from "./defaults";

/**
 * "Styl cesty" — a soft ranking preference, never a filter. 0..1 per route;
 * "any" (Překvap mě) is neutral for every route.
 */

function kinds(code: string): { city: boolean; sea: boolean } {
  const categories = getDestinationProfile(code).categories;
  return { city: categories.includes("city"), sea: categories.includes("sea") || categories.includes("warm") };
}

export function styleScore(stopCodes: string[], style: EurotripStyle): number {
  if (style === "any" || stopCodes.length === 0) return 0.5;
  const all = stopCodes.map(kinds);
  // A stop that is both (Barcelona) fits either style, a pure one fits better.
  const fit = (match: boolean, other: boolean) => (match ? (other ? 0.7 : 1) : 0);
  if (style === "cities") return all.reduce((s, k) => s + fit(k.city, k.sea), 0) / all.length;
  if (style === "sea") return all.reduce((s, k) => s + fit(k.sea, k.city), 0) / all.length;
  // "mix": both a city break and a seaside stop on the route.
  const city = all.some((k) => k.city);
  const sea = all.some((k) => k.sea);
  return city && sea ? 1 : city || sea ? 0.4 : 0;
}
