import { ACCOMMODATION_PRESETS, type AccommodationPresetId, type BookingLink } from "@/lib/accommodation/booking";
import { formatShortRange, pluralCz } from "@/lib/format/czech";
import { CheckIcon, ExternalIcon } from "@/components/ui/icons";

/**
 * "Kde přespat" — three accommodation styles that open Booking.com with
 * verified parameters only. No hotel names or prices are shown: Tripwise has
 * no accommodation data source yet (see lib/accommodation/provider.ts).
 */
export function AccommodationSection({
  city,
  checkIn,
  checkOut,
  arrivalNote,
  guests,
  preset,
  onPreset,
  link,
}: {
  city: string;
  checkIn: string;
  checkOut: string;
  arrivalNote?: string;
  guests: number;
  preset: AccommodationPresetId;
  onPreset: (preset: AccommodationPresetId) => void;
  link: BookingLink;
}) {
  const rooms = Math.max(1, Math.ceil(guests / 2));
  const chips = [city, formatShortRange(checkIn, checkOut), `${guests} ${pluralCz(guests, "host", "hosté", "hostů")}`, `${rooms} ${pluralCz(rooms, "pokoj", "pokoje", "pokojů")}`, "ceny v CZK", ...link.applied];

  return (
    <section aria-labelledby="stay-h">
      <h2 id="stay-h" className="m-0 mb-1.5 font-display text-[30px] font-bold tracking-[-0.02em]">
        Kde přespat
      </h2>
      <p className="m-0 mb-[18px] text-base text-muted">Vyber styl — Booking.com otevřeme s termínem, hosty a filtry.</p>
      <div
        role="radiogroup"
        aria-label="Styl ubytování"
        className="grid gap-3.5"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}
        onKeyDown={(event) => {
          const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
          const step = keys[event.key];
          if (!step) return;
          event.preventDefault();
          const ids = ACCOMMODATION_PRESETS.map((p) => p.id);
          const next = ids[(ids.indexOf(preset) + step + ids.length) % ids.length];
          onPreset(next);
          const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]");
          buttons[ids.indexOf(next)]?.focus();
        }}
      >
        {ACCOMMODATION_PRESETS.map((item) => {
          const on = item.id === preset;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onPreset(item.id)}
              className={`flex flex-col gap-2.5 rounded-[20px] border-2 px-[18px] pb-5 pt-[18px] text-left text-ink transition-colors hover:border-forest ${on ? "border-forest bg-[#FBFDFB]" : "border-line bg-white"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-display text-xl font-bold">{item.name}</span>
                <span className={`h-[22px] w-[22px] flex-none rounded-full border-2 ${on ? "border-forest bg-forest" : "border-line-muted bg-white"}`} />
              </span>
              <span className="flex flex-col gap-1.5">
                {item.highlights.map((rule) => (
                  <span key={rule} className="flex items-start gap-2 text-sm leading-snug">
                    <CheckIcon size={16} className="mt-0.5 flex-none text-forest" />
                    {rule}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-4 rounded-[20px] bg-forest-soft px-5 py-[18px]">
        <div className="flex-[1_1_320px]">
          <div className="text-[13px] font-bold uppercase tracking-[0.06em] text-forest">Booking.com s nastavením</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <span key={chip} className="rounded-full bg-white px-2.5 py-1.5 text-sm font-medium">
                {chip}
              </span>
            ))}
          </div>
          {arrivalNote && <p className="m-0 mt-2 text-[13px] text-forest-ink">{arrivalNote}</p>}
        </div>
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="tw-btn inline-flex items-center gap-2.5 rounded-[14px] bg-ink px-[22px] py-4 text-base font-semibold text-white no-underline hover:text-white"
        >
          Zobrazit na Booking.com
          <ExternalIcon size={16} />
        </a>
      </div>

      {link.manualRecommendations.length > 0 && <p className="m-0 mt-3 text-sm text-muted">Tip: {link.manualRecommendations.join(" ")}</p>}
    </section>
  );
}
