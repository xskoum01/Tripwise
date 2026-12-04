"use client";

import { useId, useMemo, useState } from "react";
import { CloseIcon } from "@/components/ui/icons";
import { resolveDestinationText, sameDestination, searchDestinations } from "@/lib/watch/destinations";
import type { WatchDestination } from "@/lib/watch/model";

/**
 * Tag input of destinations: cities, countries and airport codes from the
 * shared destination data, several at once. Typed text that is not a known
 * place is reported, never stored as a guess.
 */
export function DestinationPicker({ value, onChange, inputId, describedBy }: { value: WatchDestination[]; onChange: (next: WatchDestination[]) => void; inputId: string; describedBy?: string }) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const suggestions = useMemo(() => searchDestinations(text, 8).filter((option) => !value.some((v) => sameDestination(v, option.value))), [text, value]);
  const showList = open && suggestions.length > 0;

  function add(destination: WatchDestination) {
    if (!value.some((v) => sameDestination(v, destination))) onChange([...value, destination]);
    setText("");
    setActive(0);
    setNote(null);
  }

  function commitText() {
    const typed = text.trim();
    if (!typed) return;
    const resolved = resolveDestinationText(typed);
    if (resolved) add(resolved);
    else setNote(`„${typed}“ neznáme. Zkus město, zemi nebo kód letiště (např. Barcelona, Itálie, BCN).`);
  }

  return (
    <div className="relative">
      <div className="flex min-h-12 flex-wrap items-center gap-1.5 rounded-[12px] border border-line-strong bg-white px-2 py-1.5 focus-within:border-ink">
        {value.map((destination) => (
          <span key={`${destination.label}|${destination.country ?? ""}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-forest-soft py-1 pl-3 pr-1 text-sm font-semibold text-forest-dark">
            <span className="truncate">{destination.label}</span>
            <button
              type="button"
              aria-label={`Odebrat ${destination.label}`}
              onClick={() => onChange(value.filter((v) => v !== destination))}
              className="grid h-7 w-7 flex-none place-items-center rounded-full border-0 bg-transparent text-forest-dark hover:bg-white"
            >
              <CloseIcon size={12} />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={describedBy}
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={text}
          placeholder={value.length === 0 ? "Např. Barcelona, Srí Lanka, BCN" : "Přidat další…"}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(0);
            setNote(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && suggestions.length > 0) {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(suggestions.length - 1, a + 1));
            } else if (e.key === "ArrowUp" && suggestions.length > 0) {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter" || (e.key === "," && text.trim())) {
              e.preventDefault();
              if (showList && suggestions[active]) add(suggestions[active].value);
              else commitText();
            } else if (e.key === "Backspace" && !text && value.length > 0) {
              onChange(value.slice(0, -1));
            } else if (e.key === "Escape" && showList) {
              e.stopPropagation();
              e.preventDefault();
              setOpen(false);
            }
          }}
          className="min-h-9 min-w-[10ch] flex-1 border-0 bg-transparent px-1.5 text-[16px] text-ink outline-none"
        />
      </div>
      {showList && (
        <ul id={listId} role="listbox" aria-label="Návrhy destinací" className="absolute left-0 right-0 top-full z-20 m-0 mt-1 max-h-72 list-none overflow-y-auto rounded-[14px] border border-line bg-white p-1 shadow-lift">
          {suggestions.map((option, index) => (
            <li
              key={option.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => {
                e.preventDefault();
                add(option.value);
              }}
              onMouseEnter={() => setActive(index)}
              className={`flex min-h-11 cursor-pointer items-baseline justify-between gap-3 rounded-[10px] px-3 py-2 ${index === active ? "bg-paper" : ""}`}
            >
              <span className="font-semibold">{option.label}</span>
              <span className="truncate text-[13px] text-muted">{option.hint}</span>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p role="alert" className="m-0 mt-1.5 text-[13px] font-semibold text-danger-fg">
          {note}
        </p>
      )}
    </div>
  );
}
