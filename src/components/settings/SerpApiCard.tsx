"use client";

import { useEffect, useState } from "react";
import { formatRelative } from "@/lib/format/czech";
import { RefreshIcon } from "@/components/ui/icons";

type Status = {
  configured: boolean;
  enabled: boolean;
  accountError?: string;
  summary: {
    month: string;
    usedThisMonth: number;
    usedToday: number;
    usedLastHour: number;
    remaining: number;
    remainingByAccount?: number;
    reserve: number;
    dailyLimit: number;
    account?: { fetchedAt: string; planName?: string; searchesPerMonth?: number; totalSearchesLeft?: number; thisMonthUsage?: number; renewalDate?: string };
  };
  categories: Array<{ id: string; label: string; used: number; allocation: number }>;
  limits: { monthlyLimit: number; reserveCredits: number; dailyLimit: number; hourlyLimit: number; maxCreditsPerSearch: number; maxCreditsPerScan: number; cacheTtlMinutes: { explore: number; flights: number; booking: number } };
  cacheEntries: number;
  profiles: Array<{ id: string; label: string; description: string; origins: string[]; enabled: boolean }>;
};

/** Administrace → SerpApi: real quota from the free Account API + Tripwise's own credit ledger. */
export function SerpApiCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [scan, setScan] = useState<{ profile: string; message?: string; running: boolean } | null>(null);

  async function load(refresh = false) {
    try {
      const res = await fetch(`/api/serpapi/status${refresh ? "?refresh=1" : ""}`);
      setStatus((await res.json()) as Status);
    } catch {
      setStatus(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/serpapi/status")
      .then((res) => res.json())
      .then((body: Status) => !cancelled && setStatus(body))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshProfile(profile: string) {
    if (scan?.running) return;
    setScan({ profile, running: true });
    try {
      const res = await fetch("/api/discovery/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profiles: [profile] }) });
      const body = await res.json();
      setScan({ profile, running: false, message: res.ok ? `Hotovo: ${body.summary.added} nových, ${body.summary.updated} znovu ověřených nabídek.` : body.error });
      void load();
    } catch {
      setScan({ profile, running: false, message: "Server neodpověděl." });
    }
  }

  if (!status) return <p className="m-0 text-muted">Načítáme…</p>;
  if (!status.configured) {
    return <p className="m-0 text-[15px] text-body">SerpApi není nakonfigurované. Přidej <code>SERPAPI_API_KEY</code> do <code>.env.local</code> a restartuj server — vyhledávání do té doby používá záložní zdroje.</p>;
  }

  const { summary, limits } = status;
  const account = summary.account;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-forest-soft px-4 py-3">
          <div className="text-sm text-forest-ink">Zbývá kreditů</div>
          <div className="font-display text-3xl font-bold text-forest-dark">{account?.totalSearchesLeft ?? summary.remaining}</div>
          <div className="text-xs text-forest-ink">{account ? `podle SerpApi · ${formatRelative(account.fetchedAt)}` : "podle evidence Tripwise"}</div>
        </div>
        <div className="rounded-2xl border border-line px-4 py-3">
          <div className="text-sm text-muted">Spotřeba tento měsíc</div>
          <div className="font-display text-3xl font-bold">{account?.thisMonthUsage ?? summary.usedThisMonth}</div>
          <div className="text-xs text-muted">Tripwise evidence: {summary.usedThisMonth} · dnes {summary.usedToday}/{limits.dailyLimit}</div>
        </div>
        <div className="rounded-2xl border border-line px-4 py-3">
          <div className="text-sm text-muted">Tarif</div>
          <div className="font-display text-xl font-bold">{account?.planName ?? "—"}</div>
          <div className="text-xs text-muted">{account?.searchesPerMonth ? `${account.searchesPerMonth} hledání/měsíc` : ""}{account?.renewalDate ? ` · obnova ${account.renewalDate}` : ""}</div>
        </div>
      </div>
      {status.accountError && <p className="m-0 text-sm text-danger-fg">Account API: {status.accountError}</p>}

      <div>
        <p className="m-0 mb-2 text-sm font-bold">Rozdělení kreditů (měsíc {summary.month})</p>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {status.categories.map((c) => {
            const pct = c.allocation > 0 ? Math.min(100, Math.round((c.used / c.allocation) * 100)) : 0;
            return (
              <li key={c.id}>
                <div className="flex justify-between text-sm">
                  <span>{c.label}</span>
                  <span className="text-muted">
                    {c.used} / {c.allocation}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-sand" role="progressbar" aria-valuenow={c.used} aria-valuemax={c.allocation} aria-label={c.label}>
                  <div className="h-full rounded-full bg-forest" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="m-0 mt-2 text-xs text-muted">
          Rezerva {limits.reserveCredits} kreditů · max {limits.maxCreditsPerSearch} na jedno hledání · max {limits.maxCreditsPerScan} na jedno objevování · denní limit {limits.dailyLimit} · cache: {status.cacheEntries} odpovědí (Explore{" "}
          {Math.round(limits.cacheTtlMinutes.explore / 60)} h, Flights {limits.cacheTtlMinutes.flights} min). Nevyužité kredity kategorie lze při ručním použití půjčit z jiných (kromě rezervy).
        </p>
        <button type="button" onClick={() => void load(true)} className="mt-2 inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-sm font-semibold text-forest">
          <RefreshIcon size={14} /> Načíst aktuální stav účtu (zdarma)
        </button>
      </div>

      <div>
        <p className="m-0 mb-2 text-sm font-bold">Profily objevování (1 kredit za profil a letiště, pokud není v cache)</p>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {status.profiles.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-soft px-3 py-2">
              <span className="text-sm">
                <b>{p.label}</b> <span className="text-muted">· {p.description} · {p.origins.join(", ")}</span>
                {!p.enabled && <span className="ml-1 text-xs text-muted">(vypnuto)</span>}
              </span>
              <button
                type="button"
                disabled={!p.enabled || scan?.running}
                onClick={() => void refreshProfile(p.id)}
                className="rounded-lg border border-line-strong bg-white px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-50"
              >
                {scan?.running && scan.profile === p.id ? "Objevujeme…" : `Obnovit (≤ ${p.origins.length} kr.)`}
              </button>
            </li>
          ))}
        </ul>
        {scan?.message && <p className="m-0 mt-2 text-sm text-muted">{scan.message}</p>}
      </div>
    </div>
  );
}
