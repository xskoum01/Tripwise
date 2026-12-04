import type { Metadata } from "next";
import { allDestinationProfiles } from "@/lib/destinations/profiles";
import { eurotripMaxDestinations, getEurotripConfig, isEurotripLiveSearchAvailable } from "@/lib/eurotrip/config";
import { isHomeAirport } from "@/lib/eurotrip/eligibility";
import { isEuropeanStop } from "@/lib/eurotrip/geo";
import { dateBounds, rollingWindow, selectableMonths } from "@/lib/eurotrip/request";
import { monthLabel } from "@/lib/format/czech";
import { ROUTES } from "@/lib/routes";
import { EurotripPlanner } from "@/components/eurotrip/EurotripPlanner";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Eurotrip – jedna dovolená, několik zemí",
  description: "Tripwise poskládá z jednosměrných letenek okružní cestu po Evropě: několik měst, minimální pobyty a let domů.",
  alternates: { canonical: ROUTES.eurotrip },
};

/** Suggestions for "Musím navštívit" (European cities, Czech names) — free text is resolved by the search's destination parser. */
function destinationNames(): string[] {
  const names = allDestinationProfiles()
    .filter((p) => !isHomeAirport(p.code) && p.appeal >= 2 && isEuropeanStop(p.code))
    .map((p) => p.city);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, "cs"));
}

export default function EurotripPage() {
  const now = new Date();
  const config = getEurotripConfig();
  return (
    <main className="mx-auto max-w-site px-4 pb-24 pt-8 sm:px-6">
      <header className="mb-8 max-w-3xl">
        <p className="m-0 mb-2 text-sm font-bold uppercase tracking-[0.08em] text-forest">Eurotrip</p>
        <h1 className="m-0 font-display text-[clamp(38px,5vw,64px)] font-bold leading-[1.02] tracking-[-0.03em]">Jedna dovolená. Několik zemí.</h1>
        <p className="m-0 mt-4 text-[17px] leading-relaxed text-body">
          Řekni, odkud a kdy chceš letět, a Tripwise složí okružní cestu z jednosměrných letenek — třeba Praha → Barcelona → Milán → Praha. Trasy hledáme v reálných
          nabídkách s konkrétními daty; v každém městě zůstaneš aspoň pár nocí a na konci tě čeká let domů.
        </p>
      </header>
      {config.enabled ? (
        <EurotripPlanner
          liveAvailable={isEurotripLiveSearchAvailable()}
          unavailableMessage="Živé vyhledávání letů je teď vypnuté, proto nové trasy hledat nemůžeme. Uložené Eurotripy najdeš v Oblíbených."
          months={selectableMonths(now).map((m) => ({ value: m, label: monthLabel(m) }))}
          rolling={rollingWindow(now)}
          bounds={dateBounds(now)}
          maxDestinations={eurotripMaxDestinations()}
          destinationNames={destinationNames()}
        />
      ) : (
        <p className="m-0 rounded-[18px] bg-sun-bg px-5 py-4 text-[15px] font-medium text-sun-fg">Eurotrip je momentálně vypnutý.</p>
      )}
    </main>
  );
}
