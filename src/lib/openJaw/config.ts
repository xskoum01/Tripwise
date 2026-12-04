/**
 * Open-jaw comparison flag (server side). Off by default: the live check on
 * 2026-12-04 (Google Flights one-way, STN → PRG,PED,BRQ,OSR,VIE) returned no
 * results, so the provider call is not yet proven — see docs/OPEN_JAW.md.
 */
export function isOpenJawEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OPEN_JAW_ENABLED === "true";
}
