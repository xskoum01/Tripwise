"use client";

import Link from "next/link";
import { collapseVariants } from "@/lib/discovery/browse";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatRelative, formatShortRange, nightsLabel, originName, pluralCz } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";
import { comparablePrice } from "@/lib/watch/criteria";
import { criteriaParts, KIND_LABEL, STATUS_LABEL } from "@/lib/watch/describe";
import type { RuleMatch } from "@/lib/watch/matching";
import type { PricePoint, WatchRule } from "@/lib/watch/model";
import { summaryText } from "@/lib/watch/opportunity";
import { Sparkline } from "./Sparkline";

/**
 * Compact card of one watch: name, effective criteria, match count, best
 * price, last evaluation, status — and the actions Zobrazit nabídky,
 * Upravit, Zkontrolovat nyní, Pozastavit / Obnovit, Ukončit (Smazat only
 * once ended).
 */

export const isFlexible = (rule: WatchRule) => rule.kind !== "exact-flight" && rule.kind !== "eurotrip";

function OfferLine({ offer, price, note }: { offer: CatalogueOffer; price?: number; note?: string }) {
  return (
    <li className="m-0">
      <Link href={tripPath(offer.id)} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-xl px-3 py-2 text-[15px] text-ink no-underline hover:bg-paper">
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

function ExactDetails({ rule, match, history }: { rule: WatchRule; match: Extract<RuleMatch, { kind: "exact" }>; history?: PricePoint[] }) {
  const values = (history ?? []).map((p) => p.priceCzk);
  const current = match.current?.priceCzk;
  // Same itinerary, so a change since the start is a real change of this flight's price.
  const change = priceChange(history, current);
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Sparkline values={values} label={`Pozorované ceny tohoto letu (${values.length})`} />
        <div>
          {match.availability === "available" && match.current ? (
            <>
              <div className="font-display text-[24px] font-bold leading-tight">
                {formatCzk(current)} <span className="text-sm font-medium text-muted">/ os.</span>
              </div>
              {change && <span className={`mt-1 inline-block rounded-full px-2 py-[3px] text-[13px] font-bold ${change.delta < 0 ? "bg-forest-soft text-forest-dark" : "bg-danger-bg text-danger-fg"}`}>{change.text}</span>}
            </>
          ) : (
            <p className="m-0 text-sm font-semibold text-sun-fg">
              {match.availability === "changed" ? "Pod stejným odkazem jsou teď jiné lety — cenu nesrovnáváme a jiný let nedosazujeme." : "Let teď v katalogu není (vypršel nebo ho objevování zatím znovu nenašlo)."}
            </p>
          )}
        </div>
      </div>
      {(match.betterDates.length > 0 || match.betterConnections.length > 0) && (
        <ul className="m-0 list-none rounded-2xl border border-line-soft p-1">
          {match.betterDates.slice(0, 1).map((offer) => (
            <OfferLine key={offer.id} offer={offer} note="levnější termín" />
          ))}
          {match.betterConnections.slice(0, 1).map((offer) => (
            <OfferLine key={offer.id} offer={offer} note="lepší spojení" />
          ))}
        </ul>
      )}
      {rule.kind === "exact-flight" && (
        <Link href={tripPath(rule.exact.offerId)} className="self-start text-sm font-semibold text-forest">
          Detail hlídaného letu
        </Link>
      )}
    </div>
  );
}

function FlexibleStats({ rule, match }: { rule: WatchRule; match: Extract<RuleMatch, { kind: "flexible" }> }) {
  const shown = collapseVariants(match.matches);
  const best = match.best ? comparablePrice(match.best, rule.criteria.budgetKind) : undefined;
  if (shown.length === 0) {
    return (
      <p className="m-0 text-[15px] text-muted">
        Teď nic neodpovídá{match.uncertain.length > 0 ? ` (${match.uncertain.length} nejisté — chybí údaje)` : ""}. Dáme vědět, až se něco objeví.
      </p>
    );
  }
  return (
    <p className="m-0 text-[15px]">
      <b>{shown.length}</b> {pluralCz(shown.length, "odpovídající nabídka", "odpovídající nabídky", "odpovídajících nabídek")} · nejlevnější <b>{formatCzk(best)}</b> / os.
      {rule.criteria.budgetKind === "total" ? " (celý výlet)" : ""}
      {match.best && (
        <span className="text-muted">
          {" "}
          ({match.best.city}, {formatShortRange(match.best.departDate, match.best.returnDate)})
        </span>
      )}
    </p>
  );
}

const btn = "min-h-11 rounded-xl border border-line-strong bg-white px-3.5 text-[15px] font-semibold text-ink";

export function RuleCard({
  rule,
  match,
  history,
  unread,
  now,
  checking,
  onShowOffers,
  onEdit,
  onCheck,
  onPause,
  onResume,
  onEnd,
  onDelete,
}: {
  rule: WatchRule;
  match?: RuleMatch;
  history?: PricePoint[];
  unread: number;
  now: Date;
  checking: boolean;
  onShowOffers: () => void;
  onEdit: () => void;
  onCheck: () => void;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
  onDelete: () => void;
}) {
  const statusCls = rule.status === "active" ? "bg-forest-soft text-forest-dark" : rule.status === "paused" ? "bg-sun-bg text-sun-fg" : "bg-sand text-body";
  const flexible = isFlexible(rule);
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-[22px] border border-line bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-forest">{KIND_LABEL[rule.kind]}</p>
          <h3 className="m-0 mt-0.5 break-words font-display text-[20px] font-bold leading-[1.2]">{rule.title}</h3>
        </div>
        <div className="flex flex-none flex-col items-end gap-1.5">
          <span className={`rounded-full px-2.5 py-[5px] text-[13px] font-bold ${statusCls}`}>
            {STATUS_LABEL[rule.status]}
            {rule.status === "ended" && rule.endedReason === "past" ? " · termín minul" : ""}
          </span>
          {unread > 0 && (
            <span className="rounded-full bg-forest px-2.5 py-[5px] text-[13px] font-bold text-white">
              {unread} {pluralCz(unread, "novinka", "novinky", "novinek")}
            </span>
          )}
        </div>
      </div>

      {flexible ? (
        <p className="m-0 text-[14px] leading-snug text-body">{summaryText(rule.criteria)}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Podmínky hlídače">
          {criteriaParts(rule).map((part) => (
            <li key={part} className="rounded-full bg-canvas px-2.5 py-[5px] text-[13px] font-medium text-body">
              {part}
            </li>
          ))}
        </ul>
      )}

      {rule.status !== "ended" &&
        (!match ? (
          <p className="m-0 text-sm text-muted">Čekáme na data katalogu…</p>
        ) : match.kind === "flexible" ? (
          <FlexibleStats rule={rule} match={match} />
        ) : match.kind === "exact" ? (
          <ExactDetails rule={rule} match={match} history={history} />
        ) : match.snapshot ? (
          <p className="m-0 text-[15px]">
            Uložená cena Eurotripu: <b>{formatCzk(match.snapshot.priceCzk)}</b> / os.
          </p>
        ) : (
          <p className="m-0 text-sm text-muted">Ceny Eurotripu porovnáváme jen z uložených dat v tomto prohlížeči — žádné automatické placené hledání.</p>
        ))}

      <p className="m-0 text-[13px] text-muted">
        {rule.status === "paused" ? "Pozastavený — nekontrolujeme. " : ""}
        {rule.lastCheckedAt ? `Naposledy porovnáno s katalogem ${formatRelative(rule.lastCheckedAt, now)}` : "Zatím neporovnáno s katalogem"}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
        {rule.status !== "ended" && (
          <button type="button" onClick={onShowOffers} className="min-h-11 rounded-xl border-0 bg-ink px-3.5 text-[15px] font-semibold text-white">
            Zobrazit nabídky
          </button>
        )}
        <button type="button" onClick={onEdit} className={btn}>
          {rule.status === "ended" && rule.endedReason === "past" && flexible ? "Upravit termín" : "Upravit"}
        </button>
        {rule.status === "active" && (
          <button type="button" onClick={onCheck} disabled={checking} title="Porovná s nabídkami v katalogu — zdarma, nehledá nové ceny u aerolinek." className={`${btn} disabled:opacity-60`}>
            {checking ? "Kontrolujeme…" : "Zkontrolovat nyní"}
          </button>
        )}
        {rule.status === "active" && (
          <button type="button" onClick={onPause} className={btn}>
            Pozastavit
          </button>
        )}
        {rule.status === "paused" && (
          <button type="button" onClick={onResume} className="min-h-11 rounded-xl border-0 bg-forest px-3.5 text-[15px] font-semibold text-white">
            Obnovit
          </button>
        )}
        {rule.status !== "ended" ? (
          <button type="button" onClick={onEnd} className="ml-auto min-h-11 border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-danger-fg">
            Ukončit
          </button>
        ) : (
          <button type="button" onClick={onDelete} className="ml-auto min-h-11 border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-danger-fg">
            Smazat
          </button>
        )}
      </div>
    </article>
  );
}
