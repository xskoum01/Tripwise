"use client";

import { useCallback, useRef, useState } from "react";
import type { SearchResponse, SearchTripsInput } from "./types";

type SearchErrorBody = { error?: string; details?: string };

export type TripSearchState = {
  response: SearchResponse | null;
  loading: boolean;
  error: string | null;
  lastInput: SearchTripsInput | null;
};

/**
 * Client hook around POST /api/search (the existing search engine).
 * Ignores out-of-order responses when the user starts a new search.
 */
export function useTripSearch() {
  const [state, setState] = useState<TripSearchState>({ response: null, loading: false, error: null, lastInput: null });
  const requestId = useRef(0);

  const run = useCallback(async (input: SearchTripsInput): Promise<SearchResponse | null> => {
    const id = ++requestId.current;
    setState((current) => ({ ...current, loading: true, error: null, lastInput: input }));
    try {
      const res = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (!res.ok) {
        let message = `Server odpověděl chybou ${res.status}.`;
        if (res.status === 404) message = "API /api/search nebylo nalezeno. Restartuj dev server (npm run dev).";
        else {
          const body = (await res.json().catch(() => ({}))) as SearchErrorBody;
          if (process.env.NODE_ENV !== "production" && (body.details || body.error)) message = `Vyhledávání se nepovedlo: ${body.details ?? body.error}`;
        }
        throw new Error(message);
      }
      const response = (await res.json()) as SearchResponse;
      if (id === requestId.current) setState({ response, loading: false, error: null, lastInput: input });
      return response;
    } catch (error) {
      if (id === requestId.current) {
        setState((current) => ({ ...current, loading: false, error: error instanceof Error ? error.message : "Vyhledávání se nepovedlo. Zkus to prosím znovu." }));
      }
      return null;
    }
  }, []);

  return { ...state, run };
}
