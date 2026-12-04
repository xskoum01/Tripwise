"use client";

import Link from "next/link";
import { collapseVariants } from "@/lib/discovery/browse";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatRelative, formatShortRange, nightsLabel, originName } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";
import { comparablePrice } from "@/lib/watch/criteria";
import { criteriaParts, KIND_LABEL, STATUS_LABEL } from "@/lib/watch/describe";
import type { RuleMatch } from "@/lib/watch/matching";
import type { PricePoint, WatchRule } from "@/lib/watch/model";
import { Sparkline } from "./Sparkline";

const MAX_LISTED = 3;

function OfferRow({ offer, price, note }: { offer: CatalogueOffer; price?: number; note?: string }) {
  return (
    <li className="m-0">
      <Link href={tripPath(offer.id)} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl px-3 py-2.5 text-[15px] text-ink no-underline hover:bg-paper">
        <span className="min-w-0">
          <b>
            {originName(offer.origin)} → {offer.city}
          </b>{" "}
          <span className="text-muted">
            · {formatShortRange(offer.departDate, offer.returnDate)} · {nightsLabel(offer.nights)}
            {note ? ` · ${note}` : ""}
          </span>
        </span>
        <span className="font-semibold">{formatCzk(price ?? offer.priceCzk)}</span>
      </Link>
    </li>
  );
}

function priceChange(points: PricePoint[] | undefined, current: number | undefined) {
  const first = points?.[0]?.priceCzk;
  if (first === undefined || current === undefined || first === current) return undefined;
  const delta = current - first;
  return { delta, text: `${delta < 0 ? "↓" : "↑"} ${formatCzk(Math.abs(delta))} od začátku hlídání` };
}

function MatchDetails({ rule, match, history }: { rule: WatchRule; match?: RuleMatch; history?: PricePoint[] }) {
  if (!match) return <p className="m-0 text-sm text-muted">Čekáme na data katalogu…</p>;

  if (match.kind === "eurotrip") {
    return match.snapshot ? (
      <p className="m-0 text-[15px]">
        Uložená cena Eurotripu: <b>{formatCzk(match.snapshot.priceCzk)}</b> / os.
      </p>
    ) : (
      <p className="m-0 text-sm text-muted">Ceny Eurotripu porovnáváme jen z uložených dat v tomto prohlížeči — žádné automatické placené hledání.</p>
    );
  }

  if (match.kind === "exact") {
    const values = (history ?? []).map((p) => p.priceCzk);
    const current = match.current?.priceCzk;
    const change = priceChange(history, current);
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Sparkline values={values} label={`Pozorované ceny letu (${values.length})`} />
          <div>
            {match.availability === "available" && match.current ? (
              <>
                <div className="font-display text-[24px] font-bold leading-tight">{formatCzk(current)} <span className="text-sm font-medium text-muted">/ os.</span></div>
                {change && <span className={`mt-1 inline-block rounded-full px-2 py-[3px] text-[13px] font-bold ${change.delta < 0 ? "bg-forest-soft text-forest-dark" : "bg-danger-bg text-danger-fg"}`}>{change.text}</span>}
              </>
            ) : (
              <p className="m-0 text-sm font-semibold text-sun-fg">
                {match.availability === "changed" ? "Pod stejným odkazem jsou teď jiné lety — cenu nesrovnáváme." : "Let teď v katalogu není (vypršel nebo ho objevování zatím znovu nenašlo)."}
              </p>
            )}
          </div>
        </div>
        {(match.betterDates.length > 0 || match.betterConnections.length > 0) && (
          <ul className="m-0 list-none rounded-2xl border border-line-soft p-1">
            {match.betterDates.slice(0, 1).map((offer) => (
              <OfferRow key={offer.id} offer={offer} note="levnější termín" />
            ))}
            {match.betterConnections.slice(0, 1).map((offer) => (
              <OfferRow key={offer.id} offer={offer} note="lepší spojení" />
            ))}
          </ul>
        )}
        <Link href={tripPath(rule.kind === "exact-flight" ? rule.exact.offerId : "")} className="self-start text-sm font-semibold text-forest">
          Detail hlídaného letu
        </Link>
      </div>
    );
  }

  const shown = collapseVariants(match.matches);
  const best = match.best ? comparablePrice(match.best, rule.criteria.budgetKind) : undefined;
  const change = priceChange(history, best);
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-[15px]">
        {shown.length === 0 ? (
          <span className="text-muted">Teď nic neodpovídá — dáme vědět, až se něco objeví.</span>
        ) : (
          <>
            <b>{shown.length}</b> {shown.length === 1 ? "odpovídající výlet" : shown.length < 5 ? "odpovídající výlety" : "odpovídajících výletů"} · nejlépe za <b>{formatCzk(best)}</b> / os.
            {rule.criteria.budgetKind === "total" ? " (celý výlet)" : ""}
            {change && <span className={`ml-2 rounded-full px-2 py-[3px] text-[13px] font-bold ${change.delta < 0 ? "bg-forest-soft text-forest-dark" : "bg-danger-bg text-danger-fg"}`}>{change.text}</span>}
          </>
        )}
      </p>
      {shown.length > 0 && (
        <ul className="m-0 list-none rounded-2xl border border-line-soft p-1">
          {shown.slice(0, MAX_LISTED).map((offer) => (
            <OfferRow key={offer.id} offer={offer} price={comparablePrice(offer, rule.criteria.budgetKind)} />
          ))}
        </ul>
      )}
      {shown.length > MAX_LISTED && <p className="m-0 text-sm text-muted">a {shown.length - MAX_LISTED} další v katalogu</p>}
      {match.uncertain.length > 0 && (
        <details className="text-sm text-muted">
          <summary className="cursor-pointer py-1 font-semibold">
            Nejisté: {match.uncertain.length} (chybí údaje, neupozorňujeme)
          </summary>
          <ul className="m-0 mt-1 list-none p-0">
            {match.uncertain.slice(0, 5).map(({ offer, reasons }) => (
              <OfferRow key={offer.id} offer={offer} note={reasons.join(", ")} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function RuleCard({
  rule,
  match,
  history,
  unread,
  now,
  onEdit,
  onPause,
  onResume,
  onDelete,
}: {
  rule: WatchRule;
  match?: RuleMatch;
  history?: PricePoint[];
  unread: number;
  now: Date;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
  onDelete: () => void;
}) {
  const parts = criteriaParts(rule);
  const statusCls = rule.status === "active" ? "bg-forest-soft text-forest-dark" : rule.status === "paused" ? "bg-sun-bg text-sun-fg" : "bg-sand text-body";
  return (
    <article className="flex min-w-0 flex-col gap-3.5 rounded-[22px] border border-line bg-white p-[22px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-forest">{KIND_LABEL[rule.kind]}</p>
          <h3 className="m-0 mt-0.5 break-words font-display text-[21px] font-bold leading-[1.2]">{rule.title}</h3>
        </div>
        <div className="flex flex-none flex-col items-end gap-1.5">
          <span className={`rounded-full px-2.5 py-[5px] text-[13px] font-bold ${statusCls}`}>
            {STATUS_LABEL[rule.status]}
            {rule.status === "ended" && rule.endedReason === "past" ? " · termín minul" : ""}
          </span>
          {unread > 0 && <span className="rounded-full bg-forest px-2.5 py-[5px] text-[13px] font-bold text-white">{unread} {unread === 1 ? "novinka" : unread < 5 ? "novinky" : "novinek"}</span>}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Podmínky hlídače">
        {parts.map((part) => (
          <li key={part} className="rounded-full bg-canvas px-2.5 py-[5px] text-[13px] font-medium text-body">
            {part}
          </li>
        ))}
      </ul>
      {rule.status !== "ended" && <MatchDetails rule={rule} match={match} history={history} />}
      <p className="m-0 text-[13px] text-muted">{rule.lastCheckedAt ? `Naposledy zkontrolováno ${formatRelative(rule.lastCheckedAt, now)}` : "Zatím nezkontrolováno"}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line-soft pt-3.5">
        {rule.status !== "ended" && (
          <button type="button" onClick={onEdit} className="min-h-11 rounded-xl border border-line-strong bg-white px-3.5 text-[15px] font-semibold text-ink">
            Upravit
          </button>
        )}
        {rule.status === "active" && (
          <button type="button" onClick={onPause} className="min-h-11 rounded-xl border border-line-strong bg-white px-3.5 text-[15px] font-semibold text-ink">
            Pozastavit
          </button>
        )}
        {rule.status === "paused" && (
          <button type="button" onClick={onResume} className="min-h-11 rounded-xl border-0 bg-forest px-3.5 text-[15px] font-semibold text-white">
            Obnovit
          </button>
        )}
        {rule.status === "ended" && rule.endedReason === "past" && rule.kind !== "exact-flight" && (
          <button type="button" onClick={onEdit} className="min-h-11 rounded-xl border border-line-strong bg-white px-3.5 text-[15px] font-semibold text-ink">
            Upravit termín
          </button>
        )}
        <button type="button" onClick={onDelete} className="ml-auto min-h-11 border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-danger-fg">
          Smazat
        </button>
      </div>
    </article>
  );
}
