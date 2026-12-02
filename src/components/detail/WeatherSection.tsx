import type { OfferWeather } from "@/lib/discovery/types";

function Tile({ label, value, unit, highlight }: { label: string; value: string; unit?: string; highlight?: boolean }) {
  return (
    <div className={`rounded-[18px] p-[18px] ${highlight ? "bg-sun-bg" : "border border-line bg-white"}`}>
      <div className={`text-sm font-semibold ${highlight ? "text-sun-fg" : "text-muted"}`}>{label}</div>
      <div className="mt-1 font-display text-[34px] font-bold">
        {value}
        {unit && <span className="text-base font-medium"> {unit}</span>}
      </div>
    </div>
  );
}

function advice(weather: OfferWeather): string | undefined {
  const max = weather.maxTempC;
  if (max === undefined) return undefined;
  const rainy = (weather.rainyDays ?? 0) >= 2 || (weather.precipitationMmPerDay ?? 0) > 3;
  if (max >= 24) return rainy ? "Teplo, ale počítej s občasnými přeháňkami." : "Letní počasí — plavky a opalovací krém s sebou.";
  if (max >= 17) return rainy ? "Příjemně, jen sbal lehkou bundu a deštník." : "Příjemné počasí na procházky i posezení venku.";
  if (max >= 10) return rainy ? "Spíš chladněji a vlhko — bunda a deštník se hodí." : "Chladněji, ale na procházky po městě ideální.";
  return "Zimní počasí — teplé oblečení je nutnost.";
}

export function WeatherSection({ weather, nights }: { weather?: OfferWeather; nights: number }) {
  const days = nights + 1;
  const source =
    weather?.confidence === "forecast"
      ? "Předpověď Open-Meteo pro dny výletu"
      : `Průměr stejných dnů za posledních ${weather?.sampleYears ?? 3} let (Open-Meteo) — ne předpověď`;

  return (
    <section aria-labelledby="wx-h">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="wx-h" className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">
          Počasí v termínu výletu
        </h2>
        {weather && <span className="text-sm text-muted">{source}</span>}
      </div>
      {weather && weather.maxTempC !== undefined ? (
        <>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Tile label="Přes den" value={`${weather.maxTempC} °C`} highlight />
            {weather.minTempC !== undefined && <Tile label="V noci" value={`${weather.minTempC} °C`} />}
            {weather.sunshineHoursPerDay !== undefined && <Tile label="Slunce" value={`${Math.round(weather.sunshineHoursPerDay)} h`} unit="/ den" />}
            {weather.rainyDays !== undefined ? (
              <Tile label="Deštivé dny" value={`~ ${weather.rainyDays}`} unit={`z ${days}`} />
            ) : (
              weather.precipitationMmPerDay !== undefined && <Tile label="Srážky" value={`${weather.precipitationMmPerDay}`} unit="mm / den" />
            )}
          </div>
          {advice(weather) && <p className="m-0 mt-3 text-[15px] text-body">{advice(weather)}</p>}
        </>
      ) : (
        <p className="m-0 rounded-[18px] border border-dashed border-line-dashed bg-paper px-5 py-4 text-[15px] text-muted">
          Počasí pro tuto destinaci a termín zatím nemáme — buď chybí souřadnice destinace, nebo meteorologická služba neodpověděla.
        </p>
      )}
    </section>
  );
}
