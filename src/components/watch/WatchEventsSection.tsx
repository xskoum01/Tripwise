"use client";

import Link from "next/link";
import { formatRelative } from "@/lib/format/czech";
import { tripPath } from "@/lib/routes";
import { EVENT_LABEL, eventText } from "@/lib/watch/describe";
import type { WatchEvent, WatchRule } from "@/lib/watch/model";

/** "Nové příležitosti": unread alerts with their trips; older (read) alerts collapsed below. */

function EventRow({ event, rule, now, onRead }: { event: WatchEvent; rule?: WatchRule; now: Date; onRead?: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-soft px-[18px] py-3.5 last:border-b-0">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-[3px] text-[12px] font-bold ${event.kind === "price-drop" || event.kind === "target-reached" ? "bg-forest text-white" : "bg-forest-soft text-forest-dark"}`}>{EVENT_LABEL[event.kind]}</span>
          <span className="text-[13px] text-muted">
            {rule?.title ?? "Hlídač"} · {formatRelative(event.createdAt, now)}
          </span>
        </div>
        <p className="m-0 mt-1 break-words text-[15px] font-semibold">{eventText(event)}</p>
      </div>
      <div className="flex flex-none items-center gap-2">
        {onRead && (
          <button type="button" onClick={onRead} className="min-h-11 border-0 bg-transparent px-2 text-sm font-semibold text-muted hover:text-ink">
            Přečteno
          </button>
        )}
        {event.offer && (
          <Link href={tripPath(event.offer.offerId)} onClick={onRead} className="inline-flex min-h-11 items-center rounded-xl border border-line-strong px-3.5 text-[15px] font-semibold text-ink no-underline">
            Zobrazit výlet
          </Link>
        )}
      </div>
    </li>
  );
}

export function WatchEventsSection({ events, rules, now, onRead }: { events: WatchEvent[]; rules: WatchRule[]; now: Date; onRead: (keys: string[] | "all") => void }) {
  const byId = new Map(rules.map((rule) => [rule.id, rule] as const));
  const visible = events.filter((event) => byId.has(event.ruleId));
  const unread = visible.filter((event) => !event.readAt);
  const read = visible.filter((event) => event.readAt).slice(0, 10);
  if (visible.length === 0) return null;
  return (
    <section aria-labelledby="no-h" className="mt-14">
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
            <EventRow key={event.key} event={event} rule={byId.get(event.ruleId)} now={now} onRead={() => onRead([event.key])} />
          ))}
        </ul>
      )}
      {read.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-2 text-sm font-semibold text-muted">Starší upozornění ({read.length})</summary>
          <ul className="m-0 list-none overflow-hidden rounded-3xl border border-line bg-white p-0 opacity-80">
            {read.map((event) => (
              <EventRow key={event.key} event={event} rule={byId.get(event.ruleId)} now={now} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
