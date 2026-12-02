# Tripwise — Visual assets & licences

## Design reference

The presentation layer implements the approved Claude Design export
(`Tripwise-project.zip` / `Tripwise.html`: pages *Objevuj*, *Detail výletu*,
*Vyhledávač*, *Oblíbené a porovnání*, *Hlídač letenek*, components *Navigace*
and *Karta výletu*). The export itself is **not** committed.

## Photos from the design export

Stored in `public/images/destinations/`:

| File | Subject | Used for |
|---|---|---|
| `vernazza-cinque-terre.jpg` | Vernazza, Cinque Terre | Homepage hero (labelled "ilustrační foto") |
| `lisabon-tramvaj.jpg` | Lisbon tram | Destination `LIS` |
| `sevilla-giralda.jpg` | Seville cathedral & Giralda | Destination `SVQ` |
| `rim-koloseum.jpg` | Colosseum, Rome | Destinations `FCO`, `CIA` |
| `santorini-oia.jpg` | Oia, Santorini | Destination `JTR` |

These files were uploaded into the design by its author; the export contains
no author/licence metadata. **Before any public deployment, confirm their
origin and licence** (or replace them). A photo is only ever shown for the
destination it depicts — never as a stand-in for another place.

The design export references further photos (`/_blob/…`) for Barcelona, Split,
Nice, Porto, Dubrovnik, Mykonos, Amsterdam, Athens, Copenhagen, Venice and
Paris that were **not included** in the export, so they could not be used.

## Wikimedia Commons photos (runtime)

For other destinations `src/lib/destinations/photoService.ts` resolves the lead
image of the Czech Wikipedia article and reads author + licence from the
Commons file metadata. Rules:

- JPEG photos only; collages, maps, flags, coats of arms, PNG/SVG are rejected.
- No licence metadata → photo not used.
- Author and licence are shown on the trip detail hero, in image `title`
  attributes and on *Nastavení → Zdroje dat* (with a link to the file page).
- Images are hot-linked from `upload.wikimedia.org` / `thumb.wikimedia.org`
  (not re-hosted). Lookups are cached in `.data/destination-photos.json`, run
  only during scans or explicit photo requests, 1 s apart, and stop on HTTP 429.
- Destinations without a usable photo get a designed gradient placeholder.

## Fonts

Bricolage Grotesque and Inter via `next/font/google` (self-hosted at build
time) — both SIL Open Font License 1.1.

## Weather data

Open-Meteo (forecast, ERA5 archive, climate API) — CC BY 4.0, attribution on
*Nastavení → Zdroje dat*.
