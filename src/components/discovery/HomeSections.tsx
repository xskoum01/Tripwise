import Link from "next/link";
import { BellIcon, SparkleIcon } from "@/components/ui/icons";
import { RefreshCatalogueButton } from "./RefreshCatalogueButton";
import { ROUTES } from "@/lib/routes";

export function HowItWorks() {
  const steps = [
    ["Objev výlet", "Projdi nabídky, které jsme našli, nebo popiš, kam chceš."],
    ["Kup letenku", "Otevřeš web aerolinky s trasou a termínem — nebo dostaneš přesný návod, co zadat."],
    ["Vyber ubytování", "Booking.com otevřeme s daty, počtem hostů i ověřenými filtry."],
  ];
  return (
    <section aria-labelledby="how-h" className="mx-auto max-w-site px-4 pt-24 sm:px-6">
      <div className="flex flex-wrap items-start gap-10 rounded-[28px] bg-forest p-[clamp(24px,4vw,56px)] text-white">
        <div className="flex-[1_1_320px]">
          <h2 id="how-h" className="m-0 mb-3.5 font-display text-[clamp(28px,3vw,40px)] font-bold leading-[1.05] tracking-[-0.02em]">
            Od nápadu k odletu na tři kliknutí
          </h2>
          <p className="m-0 text-[17px] leading-[1.55] text-forest-mist">
            Tripwise nic neprodává. Letenku koupíš přímo u aerolinky a ubytování na Booking.com — my ti jen připravíme cestu.
          </p>
        </div>
        <ol className="m-0 grid flex-[2_1_520px] list-none gap-4 p-0" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          {steps.map(([title, text], index) => (
            <li key={title} className="rounded-[20px] border border-white/15 bg-white/[0.08] p-[22px]">
              <span className="font-display text-[32px] font-bold text-forest-glow">{index + 1}</span>
              <p className="m-0 mb-1 mt-2 text-[17px] font-bold">{title}</p>
              <p className="m-0 text-[15px] leading-normal text-forest-mist">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function WatchCta() {
  return (
    <section className="mx-auto max-w-site px-4 pt-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-3xl border border-line bg-white px-6 py-7 sm:px-8">
        <div className="flex items-center gap-[18px]">
          <span className="grid h-[52px] w-[52px] flex-none place-items-center rounded-2xl bg-forest-soft text-forest">
            <BellIcon size={24} />
          </span>
          <div>
            <p className="m-0 mb-1 text-lg font-bold">Nevíš kam, ale víš kdy?</p>
            <p className="m-0 text-[15px] text-muted">Ulož si hledání nebo výlet a v Hlídači letenek uvidíš, jak se ceny vyvíjejí.</p>
          </div>
        </div>
        <Link href={ROUTES.watchlist} className="rounded-[14px] bg-ink px-[22px] py-[15px] font-semibold text-white no-underline hover:text-white">
          Otevřít Hlídač letenek
        </Link>
      </div>
    </section>
  );
}

/** Shown when the catalogue has no active offers yet. */
export function EmptyCatalogue({ allowed, disabledReason, running }: { allowed: boolean; disabledReason?: string; running: boolean }) {
  return (
    <section id="katalog" className="mx-auto max-w-site px-4 pt-16 sm:px-6">
      <div className="relative overflow-hidden rounded-[28px] border border-line bg-paper px-6 py-14 sm:px-12">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-forest-soft" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-sun-bg" />
        <div className="relative max-w-[640px]">
          <p className="m-0 mb-2 text-sm font-semibold uppercase tracking-[0.08em] text-forest">Katalog výletů</p>
          <h2 className="m-0 mb-3 font-display text-[clamp(28px,3.4vw,40px)] font-bold tracking-[-0.02em]">Zatím tu nejsou žádné aktuální nabídky</h2>
          <p className="m-0 mb-6 text-[17px] leading-[1.6] text-body">
            Ukazujeme jen skutečné ceny, které jsme v posledních dnech opravdu našli — žádné ukázkové nabídky. Spusť objevování a Tripwise projde levné lety z
            nastavených letišť na několik týdnů dopředu. Nebo rovnou popiš, kam chceš letět.
          </p>
          <div className="flex flex-wrap items-start gap-3">
            <RefreshCatalogueButton allowed={allowed} disabledReason={disabledReason} running={running} variant="primary" />
            <Link href={ROUTES.search} className="tw-btn inline-flex items-center gap-2 rounded-[14px] border-[1.5px] border-ink bg-white px-5 py-[13px] font-semibold text-ink no-underline">
              <SparkleIcon size={18} />
              Chytrý vyhledávač
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
