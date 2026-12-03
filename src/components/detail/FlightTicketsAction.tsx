"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { BookingPlan } from "@/lib/flights/bookingPlan";
import { formatDayShort } from "@/lib/format/czech";
import { ChevronDownIcon, ExternalIcon } from "@/components/ui/icons";

/**
 * The flight action of the hero price panel and the cost panel.
 * One airline (or one verified link) → a plain link, as before.
 * Different airlines there and back → "Otevřít letenky" opens a small menu with
 * one link per direction and Google Flights for the whole trip. Opening the
 * menu never opens tabs by itself — the user picks one link.
 */
export function FlightTicketsAction({ plan, className, icon, align = "right" }: { plan: BookingPlan; className: string; icon?: ReactNode; align?: "left" | "right" | "stretch" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (plan.kind === "single") {
    return (
      <a href={plan.link.url} target="_blank" rel="noopener noreferrer" className={className}>
        {icon}
        {plan.cta}
      </a>
    );
  }

  // "right": under the button's right edge on wide screens; on phones the button sits on the left, so open to the right.
  const position = align === "left" ? "left-0" : align === "stretch" ? "left-0 right-0" : "left-0 sm:left-auto sm:right-0";
  return (
    <div ref={rootRef} className={`relative ${align === "stretch" ? "flex" : "flex flex-1 sm:flex-none"}`}>
      <button ref={buttonRef} type="button" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen((v) => !v)} className={`${className} w-full cursor-pointer border-0`}>
        {icon}
        Otevřít letenky
        <ChevronDownIcon size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={menuId} className={`absolute top-full z-20 mt-2 min-w-[290px] rounded-[18px] border border-line bg-white p-2 text-left text-ink shadow-float ${position}`}>
          <p className="m-0 px-3 pb-1.5 pt-2 text-[13px] text-muted">Tam a zpět letí různé aerolinky.</p>
          <ul className="m-0 list-none p-0">
            {plan.directions.map((d) => (
              <li key={d.direction}>
                <a
                  href={d.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-ink no-underline hover:bg-canvas hover:text-ink"
                >
                  <span>
                    <span className="block text-xs font-bold uppercase tracking-[0.08em] text-forest">
                      {d.label} · {d.from} → {d.to} · {formatDayShort(d.date)}
                    </span>
                    <span className="block text-[15px] font-semibold">{d.cta}</span>
                    <span className="block text-xs text-muted">{d.note}</span>
                  </span>
                  <ExternalIcon size={14} />
                </a>
              </li>
            ))}
            <li className="mt-1 border-t border-line-soft pt-1">
              <a
                href={plan.combined.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-ink no-underline hover:bg-canvas hover:text-ink"
              >
                <span>
                  <span className="block text-[15px] font-semibold">{plan.combined.cta}</span>
                  <span className="block text-xs text-muted">{plan.combined.note}</span>
                </span>
                <ExternalIcon size={14} />
              </a>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
