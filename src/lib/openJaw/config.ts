/**
 * Open-jaw comparison flag (server side). Off by default until enabled per deployment. Provider evidence
 * (2026-12-05): one-way Google Flights works for one and for two comma-separated arrival airports
 * (BCN → PRG,VIE: flights to both); the comparison therefore asks for home + one alternative only.
 * The 2026-12-04 empty result had five arrival airports — see docs/OPEN_JAW.md.
 */
export function isOpenJawEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OPEN_JAW_ENABLED === "true";
}
