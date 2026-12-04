import type { PhotoMap } from "@/lib/destinations/photos";
import { HERO_PHOTO } from "@/lib/destinations/photos";
import { Card } from "@/components/settings/Card";

const DATA_SOURCES: Array<{ name: string; use: string }> = [
  { name: "Google Flights a Google Travel Explore (přes SerpApi)", use: "ceny a časy letů, objevování destinací" },
  { name: "Weby aerolinek", use: "odkazy na rezervaci s předvyplněnou trasou a termínem" },
  { name: "Booking.com", use: "odkaz na hledání ubytování; ceny ubytování jsou jen náš odhad" },
  { name: "Open-Meteo", use: "předpověď a klimatické údaje o počasí (CC BY 4.0)" },
  { name: "Wikimedia Commons", use: "fotografie destinací s uvedením autora a licence" },
];

/** Public information: what Tripwise is, where data comes from, photo attribution and licences. */
export function AboutPage({ photos }: { photos: PhotoMap }) {
  const wikimediaPhotos = Object.entries(photos).filter(([, photo]) => photo.kind === "wikimedia" && photo.credit);

  return (
    <main className="mx-auto max-w-[920px] px-4 pb-24 pt-8 sm:px-6">
      <h1 className="m-0 font-display text-[clamp(36px,4.4vw,56px)] font-bold leading-[1.02] tracking-[-0.03em]">O aplikaci</h1>
      <p className="m-0 mb-8 mt-2 text-[17px] text-muted">
        Tripwise pomáhá najít levné výlety z Česka a okolí. Není cestovní kancelář ani prodejce letenek — rezervuješ vždy přímo u aerolinky nebo ubytování.
      </p>

      <div className="flex flex-col gap-5">
        <Card id="zdroje" title="Zdroje dat" description="Ceny letenek jsou orientační; zdroj a čas poslední kontroly uvádíme u každé nabídky. Aktuální cenu vždy ověř při rezervaci.">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {DATA_SOURCES.map((source) => (
              <li key={source.name} className="rounded-2xl border border-line-soft px-4 py-3">
                <div className="font-semibold">{source.name}</div>
                <div className="text-sm text-muted">{source.use}</div>
              </li>
            ))}
          </ul>
        </Card>

        <Card id="fotografie" title="Fotografie a licence">
          <ul className="m-0 flex flex-col gap-1.5 pl-5 text-sm leading-relaxed text-body">
            <li>
              Fotografie Lisabonu, Sevilly, Říma, Santorini a Vernazzy ({HERO_PHOTO.alt.toLowerCase()}) pocházejí ze schváleného návrhu Tripwise. Původ a licenci je před veřejným
              nasazením potřeba ověřit (viz docs/ASSETS.md).
            </li>
            <li>Ostatní fotografie destinací jsou z Wikimedia Commons; autora a licenci uvádíme u každé fotky:</li>
          </ul>
          {wikimediaPhotos.length > 0 && (
            <ul className="m-0 mt-2 flex flex-col gap-1 pl-10 text-sm text-body">
              {wikimediaPhotos.map(([code, photo]) => (
                <li key={code}>
                  {photo.alt}:{" "}
                  <a href={photo.credit?.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-forest">
                    {photo.credit?.author} · {photo.credit?.license}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 mt-3 text-sm text-muted">Písma Bricolage Grotesque a Inter jsou pod licencí SIL Open Font License 1.1. Počasí: Open-Meteo (CC BY 4.0).</p>
        </Card>
      </div>
    </main>
  );
}
