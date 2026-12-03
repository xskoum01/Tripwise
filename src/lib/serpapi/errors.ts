export type SerpApiErrorCode =
  | "not_configured"
  | "auth"
  | "quota_exhausted"
  | "rate_limited"
  | "budget_blocked"
  | "timeout"
  | "bad_request"
  | "server"
  | "network";

/** Czech, user-facing explanations (never include credentials or API URLs). */
const MESSAGES: Record<SerpApiErrorCode, string> = {
  not_configured: "SerpApi není nakonfigurované (chybí SERPAPI_API_KEY).",
  auth: "SerpApi odmítlo přihlášení — zkontroluj SERPAPI_API_KEY.",
  quota_exhausted: "Měsíční kvóta SerpApi je vyčerpaná.",
  rate_limited: "SerpApi dočasně omezuje počet požadavků — zkus to později.",
  budget_blocked: "Rozpočet vyhledávání pro tuto kategorii je vyčerpán.",
  timeout: "SerpApi neodpovědělo včas.",
  bad_request: "SerpApi odmítlo dotaz (nepodporované parametry nebo letiště).",
  server: "SerpApi má dočasný problém na straně serveru.",
  network: "Spojení se SerpApi selhalo.",
};

export class SerpApiError extends Error {
  constructor(
    readonly code: SerpApiErrorCode,
    /** Sanitized technical detail (safe to log/show in diagnostics). */
    readonly detail?: string,
  ) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = "SerpApiError";
  }

  get userMessage(): string {
    return MESSAGES[this.code];
  }
}

/** Removes the API key and any api_key query parameter from arbitrary text. */
export function sanitize(text: string, apiKey?: string): string {
  let out = text.replace(/api_key=[^&\s"']+/gi, "api_key=[REDACTED]");
  if (apiKey && apiKey.length >= 8) out = out.split(apiKey).join("[REDACTED]");
  return out.slice(0, 300);
}

/** Maps an HTTP status + SerpApi error message to a typed error. */
export function errorFromResponse(status: number, message: string | undefined, apiKey?: string): SerpApiError {
  const detail = message ? sanitize(message, apiKey) : `HTTP ${status}`;
  const lower = (message ?? "").toLowerCase();
  if (status === 401 || lower.includes("invalid api key")) return new SerpApiError("auth", detail);
  if (lower.includes("run out of searches") || lower.includes("out of searches") || lower.includes("plan limit")) return new SerpApiError("quota_exhausted", detail);
  if (status === 429) return new SerpApiError("rate_limited", detail);
  if (status === 400 || status === 404) return new SerpApiError("bad_request", detail);
  if (status >= 500) return new SerpApiError("server", detail);
  return new SerpApiError("bad_request", detail);
}
