"use client";

import Link from "next/link";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { formatCzk, formatRelative, formatShortRange, nightsLabel, originName } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";
import { EVENT_LABEL, eventReason, priceFreshnessText } from "@/lib/watch/describe";
import type { WatchEvent, WatchRule } from "@/lib/watch/model";

/**
 * "Nové příležitosti": a chronological feed of alerts (newest first) —
 * destination, dates, departure airport, current price, the watch, why it
 * was raised and when the price was last actually observed. Read alerts are
 * collapsed below; history is kept.
 */

function EventRow({ event, rule, current, now, onRead }: { event: WatchEvent; rule?: WatchRule; current?: CatalogueOffer; now: Date; onRead?: () => void }) {
  const o = event.offer;
  const strong = event.kind === "price-drop" || event.kind === "target-reached" || event.kind === "new-low";
  const currentPrice = current?.priceCzk;
  const observedAt = current?.lastCheckedAt ?? o?.lastCheckedAt;
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-line-soft px-[18px] py-3.5 last:border-b-0">
      <div className="min-w-0 flex-[1_1_300px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-[3px] text-[12px] font-bold ${strong ? "bg-forest text-white" : "bg-forest-soft text-forest-dark"}`}>{EVENT_LABEL[event.kind]}</span>
          <span className="text-[13px] text-muted">
            {rule?.title ?? "Hlídač"} · {formatRelative(event.createdAt, now)}
          </span>
        </div>
        {o ? (
          <p className="m-0 mt-1 break-words text-[16px] font-semibold">
            {o.city}
            <span className="font-normal text-muted">
              {" "}
              · {formatShortRange(o.departDate, o.returnDate)} · {nightsLabel(o.nights)} · z {originName(o.origin)}
            </span>
          </p>
        ) : (
          <p className="m-0 mt-1 text-[16px] font-semibold">Eurotrip</p>
        )}
        <p className="m-0 mt-0.5 text-[14px] text-body">{eventReason(event)}</p>
        {o && <p className="m-0 mt-0.5 text-[13px] text-muted">{current ? priceFreshnessText(observedAt, now) : "Nabídka už v katalogu není — cena platila v době upozornění."}</p>}
      </div>
      <div className="flex flex-none flex-col items-end gap-1.5">
        <span className="text-right">
          <b className="text-[17px]">{formatCzk(currentPrice ?? event.priceCzk)}</b> <span className="text-[13px] text-muted">/ os.</span>
          {currentPrice !== undefined && currentPrice !== event.priceCzk && <span className="block text-[12px] text-muted">při upozornění {formatCzk(event.priceCzk)}</span>}
          {event.previousPriceCzk !== undefined && currentPrice === undefined && <span className="block text-[12px] text-muted">dříve {formatCzk(event.previousPriceCzk)}</span>}
        </span>
        <span className="flex items-center gap-1.5">
          {onRead && (
            <button type="button" onClick={onRead} className="min-h-11 border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-ink">
              Přečteno
            </button>
          )}
          {o && (
            <Link href={tripPath(o.offerId)} onClick={onRead} className="inline-flex min-h-11 items-center rounded-xl border border-line-strong px-3.5 text-[15px] font-semibold text-ink no-underline">
              Zobrazit výlet
            </Link>
          )}
        </span>
      </div>
    </li>
  );
}

export function WatchEventsSection({ events, rules, offers, now, onRead }: { events: WatchEvent[]; rules: WatchRule[]; offers: Map<string, CatalogueOffer>; now: Date; onRead: (keys: string[] | "all") => void }) {
  const byId = new Map(rules.map((rule) => [rule.id, rule] as const));
  const visible = events.filter((event) => byId.has(event.ruleId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unread = visible.filter((event) => !event.readAt);
  const read = visible.filter((event) => event.readAt).slice(0, 15);
  if (visible.length === 0) return null;
  return (
    <section aria-labelledby="no-h" className="mt-12">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="no-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
          Nové příležitosti {unread.length > 0 && <span className="text-forest">({unread.length})</span>}
        </h2>
        {unread.length > 0 && (
          <button type="button" onClick={() => onRead("all")} className="min-h-11 border-0 bg-transparent text-sm font-semibold text-forest underline underline-offset-[3px]">
            Označit vše jako přečtené
          </button>
        )}
      </div>
      {unread.length === 0 ? (
        <p className="m-0 rounded-3xl border border-dashed border-line-dashed bg-paper px-6 py-6 text-center text-muted">Nic nového od poslední kontroly.</p>
      ) : (
        <ul className="m-0 list-none overflow-hidden rounded-3xl border border-line bg-white p-0">
          {unread.map((event) => (
            <EventRow key={event.key} event={event} rule={byId.get(event.ruleId)} current={event.offer ? offers.get(event.offer.offerId) : undefined} now={now} onRead={() => onRead([event.key])} />
          ))}
        </ul>
      )}
      {read.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-2 text-sm font-semibold text-muted">Starší upozornění ({read.length})</summary>
          <ul className="m-0 list-none overflow-hidden rounded-3xl border border-line bg-white p-0 opacity-85">
            {read.map((event) => (
              <EventRow key={event.key} event={event} rule={byId.get(event.ruleId)} current={event.offer ? offers.get(event.offer.offerId) : undefined} now={now} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
