# Tripwise — Project State

## Goal

Personal low-cost trip discovery for CZ/SK/AT/PL departures — *Objevuj výlety, ne jen letenky.*
A visual catalogue of real flight deals turned into trips (weather, total budget,
accommodation), plus a Czech natural-language search. Not a booking engine.

## Pages (App Router)

| Route | Purpose |
|---|---|
| `/` **Objevuj** | Discovery homepage: hero search, "Právě nalezeno", "Úlovky týdne", catalogue with category / airport / period / budget / length filters and sorting, manual refresh, empty state |
| `/vylet/[id]` | Trip detail: photo hero, price action bar, flight legs, tiered flight link + copyable manual instructions, accommodation presets (Booking.com), weather, cost breakdown with travellers |
| `/hledat` **Vyhledávač** | Intelligent search (existing engine) with parsed chips, budget-type flip, advanced filters, shared trip cards, alternatives, retry, saved searches, collapsed technical diagnostics (the original `TripResults` view) |
| `/hlidac` **Hlídač letenek** | Watch rules (exact flight / destination / holiday / opportunity / Eurotrip) with alerts "Nové příležitosti", rule editor, saved searches with run history and batch re-run, newly discovered offers |
| `/oblibene` **Oblíbené** | Favourite trips, price change since saved, compare up to 3 |
| `/nastaveni` **Nastavení** | Default airports & travellers, catalogue status + refresh, provider status, photo licences, local data management |

## Architecture

```
src/
  app/                         pages above + API routes
    api/search                 POST → searchTrips (+ ingest real results into the catalogue)
    api/discovery              GET catalogue snapshot (read-only, no provider calls)
    api/discovery/scan         POST manual discovery scan (cooldown, lock, prod opt-in)
    api/discovery/offers       GET offers by id (favourites / tracker)
    api/destinations/photos    GET photos for airport codes (bounded lookups)
    api/providers/status       GET provider configuration
  lib/
    search/                    EXISTING engine — parser, adapters, scoring, post-processing
      searchService.ts         + buildSearchRequest(): `overrides` and `cleared` constraints
      requestChips.ts          parsed request → removable UI chips
      useTripSearch.ts         client hook for /api/search
    discovery/
      types.ts                 CatalogueOffer, ScanSummary, …
      eligibility.ts           single gate: only real priced offers (no mock/sandbox/search-only)
      offerId.ts               deterministic id = dedup key (origin, dest, dates, airline)
      offerFactory.ts          ItineraryOption → CatalogueOffer, expiry
      catalogue.ts             pure merge/dedup, price observations, freshness, pruning
      repository.ts            CatalogueRepository (JSON file store)
      scanProfiles.ts          origin groups × date windows × night ranges
      scanner.ts               sequential scan via injected searchTrips, lock, cooldown, abort on failures
      ingest.ts                user-search results → catalogue
      queries.ts               read side for pages/APIs + scan availability
      browse.ts                client filters, sorting, featured picks
      costBreakdown.ts         per-person cost by accommodation style
      presentation.ts          verified vs indicative price labels, freshness labels
    destinations/              Czech display names, categories, coordinates, photos (+ Wikimedia resolver)
    accommodation/booking.ts   Booking.com link builder (verified params only) + 3 presets
    accommodation/provider.ts  AccommodationProvider interface (no provider connected)
    flights/flightLink.ts      exact offer → prefilled airline search → homepage + manual instructions
    favourites/                localStorage favourites with snapshots (+ legacy watch flag, migrated to watch rules)
    watch/                     watch rules model, pure matching engine (no network), drafts, migration, localStorage store
    preferences/               localStorage preferences
    storage/                   JsonFileStore (atomic writes, serialized updates), LocalStore
    weather/openMeteoService   forecast ≤14 d; else 3-year ERA5 average; cached, rate-limited
  components/                  site, trips (DestinationCard), discovery, detail, search, favourites, watch, settings
                               + preserved diagnostics components (TripResults, AirlineQAPanel, BatchRunPanel, …)
```

### Discovery catalogue

- **Storage**: `.data/discovery-catalogue.json` (git-ignored) behind the `DocumentStore` interface.
  Atomic writes; read-modify-write serialized in-process; scan lock persisted for multi-process safety.
- **Scanner**: reuses `searchTrips` (all adapters, currency normalisation, weather, trip cost, scoring).
  Default plan = 2 origin groups × 3 windows of 21 days = 6 searches, 1.5 s apart (~1 min).
  Aborts after 2 consecutive failing profiles. 10-minute cooldown. Disabled in production builds unless
  `ALLOW_DISCOVERY_SCAN_IN_PRODUCTION=true`.
- **Dedup**: offer id from origin + destination + dates + airline. Verified sources are never downgraded.
- **Freshness**: fresh < 12 h, aging < 36 h, stale afterwards; expires at `lastChecked + 72 h` or at the
  departure day, whichever is first; expired offers are hidden and pruned after 14 days.
- **Price observations**: every re-confirmation (scan or search) appends to `priceHistory` (max 40).
- **Homepage** only reads the file — no provider searches on page views.

## Primary provider: SerpApi

Google Travel Explore (`serpapi-explore`) and Google Flights (`serpapi-flights`) via SerpApi, with a
credit-budgeted shared client, catalogue reuse before paid calls and the previous providers as fallback.
Details, benchmark, budget rules and open legal points: `docs/SERPAPI.md`.

## Provider Types

| Type | Examples | Notes |
|------|----------|-------|
| priced-official | Kiwi, Duffel (live), Skyscanner Live | Real prices, bookable (skeletons until configured) |
| priced (Google, paid credits) | serpapi-explore, serpapi-flights | Primary. Explore = indicative price-only; Flights = current price + times + both legs (not airline-confirmed) |
| priced-unofficial | ryanair-unofficial | Public endpoint, personal use, no guarantee |
| priced-cached | travelpayouts | Official free Aviasales Data API (token), cached ≤ ~48 h, many airlines (Wizz Air, Smartwings, easyJet …) — indicative |
| comparison links | Google Flights, Skyscanner, Kiwi.com, Pelikán | Pre-filled searches on the trip detail (no prices fetched); formats verified 2026-12-02 |
| search-only | airline-search-link | No price — search URL only |
| test/sandbox | Duffel test mode | Never enters the catalogue |
| weather/enrichment | open-meteo | Temperature, min temp, sunshine, rainy days |
| demo | mock | Never enters the catalogue |

## Budget Semantics

`TravelSearchRequest.budgetType`: `"flight"` (default) or `"total"` (applies to `totalTripEstimateCzk`).
The search page can flip it ("Myslel jsi celý výlet?") via `overrides.budgetType`.

### Source research (December 2026)

| Source | Status |
|---|---|
| Travelpayouts / Aviasales | Implemented (`travelpayoutsAdapter.ts`), needs free `TRAVELPAYOUTS_API_TOKEN` |
| Wizz Air | Not implemented — the public endpoints answer server requests with a "Human Verification" bot challenge; bypassing it would violate `SAFETY_RULES.md`. Wizz fares arrive via Travelpayouts and the Wizz search link |
| Google Flights | No public API; scraping not allowed → comparison link only |
| Skyscanner | Partner API requires approval → existing adapter skeleton + comparison link |
| Kiwi.com | Tequila API keys not available to new public users → existing adapter (works with a key) + comparison link |
| Pelikán | No public API → comparison link only |

### Highlighting & grouping

- `isHighlightWorthy` / `interestScore` (`lib/discovery/browse.ts`) rank by destination appeal
  (`profiles.ts`), distance from the departure airport (< 450 km = regional hop) and value.
  Featured tiles and "Právě nalezeno" only use highlight-worthy trips; the catalogue defaults to "Doporučené".
- Catalogue, search results and the tracker show one card per destination; further dates expand inside the card.

### Hlídač (watch rules)

- `lib/watch/model.ts` typed rules + criteria; `matching.ts` pure engine over already-loaded catalogue offers
  and stored snapshots (events: new match, target reached, price drop ≥ 10 % and ≥ 200 Kč per person,
  better dates, better connection); deduplicated by stable event keys. Prices are per person.
- Stored in localStorage `tripwise_watch` (version 1) behind `WatchRepository`; favourites marked
  "Hlídat cenu" are migrated once into exact-flight rules (favourites are not changed).
- Checks run only while Tripwise is open: /watchlist load, homepage (catalogue already in the page) and
  "Zkontrolovat teď" (re-reads `/api/discovery`, free). No background jobs, no e-mails.

## Current Limitations

- Catalogue persistence is a local JSON file — needs a writable file system and a single server
  instance; serverless/multi-instance hosting needs another `DocumentStore` implementation.
- No scheduled scans and no notifications: refresh is manual (MVP). Watching = price observations
  recorded when a scan or search re-finds the same trip.
- Without a Travelpayouts token the only priced source is the Ryanair unofficial fare finder (cheapest
  few destinations per origin/window), so the catalogue is biased towards Ryanair routes; prices are indicative.
- Favourites, preferences and saved searches live in browser localStorage (per device).
- Trip cost estimate excludes food/entries; accommodation is a rough per-destination average.
- Booking.com parameters were verified manually on 2026-12-02 and can change.
- Wikimedia rate limits mean photos fill in gradually over several scans.

## Safety Rules

See `docs/SAFETY_RULES.md`.
