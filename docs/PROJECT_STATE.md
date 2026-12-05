# Tripwise — Project State

## Goal

Personal low-cost trip discovery for CZ/SK/AT/PL departures — *Objevuj výlety, ne jen letenky.*
A visual catalogue of real flight deals turned into trips (weather, total budget,
accommodation), plus a Czech natural-language search. Not a booking engine.

## Pages (App Router)

| Route | Purpose |
|---|---|
| `/` **Objevuj** | Discovery homepage: hero search, "Právě nalezeno", "Úlovky týdne", catalogue with category chips (incl. "Exotika") and Kam / airport / period / budget / length filters |
| `/trips/[slug]` | Trip detail (`seville-from-prague-52f56a61`): photo hero, date selector, "Varianty letu", "Tvůj let", booking links (mixed-airline split), open-jaw section (flag), accommodation presets, weather, costs |
| `/search` **Vyhledávač** | Intelligent search with parsed chips, advanced filters, trip cards, alternatives, saved searches, "Hlídat toto hledání", collapsed diagnostics |
| `/watchlist` **Hlídač letenek** | Watches (exact flight, Eurotrip, and one universal "travel opportunity" form over the legacy destination / holiday / opportunity kinds), "Nové příležitosti" feed, compact watch cards with offers sheet, paused/ended section, saved searches, newly discovered offers |
| `/eurotrip` **Eurotrip** | Multi-city European trip (destination range, 2–4 at the default credit cap) from independent dated one-way offers; `/eurotrip/[slug]` detail with legs, stays, costs, per-leg refresh, save, share, watch |
| `/favorites` **Oblíbené** | Favourite trips, saved Eurotrips, price change since saved, compare up to 3 |
| `/settings` **Nastavení** | Default airports, travellers, direct/early/baggage, accommodation style, local data management |
| `/about` | Data sources, photo licences |

Legacy URLs redirect permanently (308): `/hledat`, `/hlidac`, `/oblibene`, `/nastaveni`, `/vylet/<offerId>` → canonical
slug, `/eurotrip/eurotrip-<id>` → canonical slug. Set `NEXT_PUBLIC_SITE_URL` in every deployment (canonical / og:url).

## Feature status (2026-12-04)

| Feature | Status | Evidence |
|---|---|---|
| Discovery catalogue (Europe) | ✅ live | E2E Journey A; freshness fix PR #22 |
| Worldwide discovery / long-haul | ✅ live (provider empties are transient) | 2026-12-05: Asia Explore PRG answered with `hl=cs` and `hl=en` (99 destinations, 50 priced); the `asia` scan added 56 real long-haul offers for 1 credit; Flights PRG–BKK 12 itineraries. The 2026-12-04 empties were transient — `docs/qa/phase4-2026-12-04/` |
| Date optimizer | ✅ on by default (interactive) | PR #17, NAP benchmark fixture |
| Flight variants + mixed-airline links | ✅ | E2E Journey A/G |
| Watchlist (exact flight + universal travel-opportunity form) | ✅ catalogue-only matching | Unit tests (`lib/watch/__tests__`), browser QA `docs/qa/watchlist-2026-12-04/` (8 watches, desktop + mobile, no paid requests) |
| Eurotrip | ✅ live-validated | 2026-12-05 flexible search PRG+VIE (next 3 months, 7–14 nights, 2–4 stops) live: 2 complete itineraries for 6 credits; one-way Explore from BGY works (25 offers). Per-leg refresh call (one-way Flights) verified at provider level |
| Open-jaw (alternative return airport) | ⏸ off by default, provider verified | 2026-12-05: one-way Flights for one and two arrival airports works (BCN → PRG,VIE); comparison asks for home + one alternative (PR #40). Enable with `OPEN_JAW_ENABLED=true` |
| Settings → defaults | ✅ | E2E Journey F; catalogue unaffected |
| Routing / legacy redirects | ✅ | E2E Journey G |
| Price evidence labels (route / region / exact itinerary) | ✅ implemented, validated offline | `lib/intelligence/priceEvidence.ts`; opportunity benchmark; 0 labels on the real catalogue today (too few comparable dates) — `docs/qa/intelligence-phase3-2026-12-04/` |
| Trip alternatives ("Stojí za zvážení") | ✅ implemented, browser-validated on real offers | `lib/intelligence/tripAlternatives.ts` |
| Search telemetry + hard credit reservation | ✅ | PR #36; `GET /api/telemetry`; race test fails on the old client |
| Weekday/time wishes, latest return, relative dates | ✅ | PR #37, #39 (card notes); NL benchmark 53/53 |
| Discovery step yield + deferral of persistently empty steps | ✅ implemented, simulated | `lib/discovery/stepYield.ts`; not live-verified |

QA record: `docs/qa/e2e-2026-12-04/README.md`.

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
- **Price observations**: every re-confirmation (scan or search) appends to `priceHistory` (max 40). The observation
  time is the provider's `processed_at` (a cache hit is not a new check); new points record provider and completeness.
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

### Worldwide discovery & long-haul

- Region scopes ("Asie", "Karibik", "exotika", "do Ameriky") search Google Travel Explore region areas;
  named long-haul places ("Thajsko", "Bali", "Maledivy") go to Google Flights. Details: `docs/SERPAPI.md`.
- Long-haul = > 3 500 km, or a long-haul region / > 6 h flight when the distance is unknown; European and
  North African holidays never count (`lib/search/longHaul.ts`). Long-haul wishes use the duration intent
  `longHaul` (ideal 10–21, acceptable 7–28 nights), drop the European default flight budget, and one
  connection is not penalised like a regional one (isolated scoring relief, global weights unchanged).
  Far trips under 7 nights (Gulf under 4) are never highlighted. Unknown destinations get per-region
  accommodation estimates (labelled as estimates).
- Long-haul offers live in the one homepage catalogue "Čerstvě objevené výlety" (no separate section).
  Category chip "Exotika" (after "Za teplem") = destination known to lie outside Europe (`isExoticOffer`);
  geographic filter "Kam: Celý svět / Evropa / Asie" — Asie = the regions of the search scope "Asie"
  (Asia, Middle East, Indian Ocean; `REGION_SCOPES.asia`). Region derived from the stored country, no
  new field; category and region combine with the airport, period, budget and length filters.
- Long-haul discovery profiles are rotated after the European ones (max 2 steps per scan, same credit cap).

### Hlídač (watch rules)

- Two modes. **Exact flight** (trip-detail bell → "Tento konkrétní let"): keeps itinerary identity
  (`itinerarySignature`), original price, price history, optional target; another itinerary is never
  substituted — cheaper dates / better connections are shown apart. **Travel opportunity**: one form
  (`components/watch/OpportunityForm.tsx`, state + validation in `lib/watch/opportunity.ts`) for the legacy
  kinds `destination` / `holiday` / `opportunity`; the stored kind is derived from the criteria (kept for
  backward compatibility).
- Criteria: own departure airports per watch (≥ 1), destinations as tags (cities, countries, IATA;
  OR), region (`GeoScope`, contradictions with destinations are blocking errors with fix buttons), travel
  types (Moře / Města / Za teplem / Víkendy, OR), period (rolling 3 months — default, month, range where
  the whole trip must fit, long-term = up to the 12-month catalogue horizon), nights min–max, max round-trip
  fare per person; "Další možnosti": direct only, min temperature, full-trip budget, passengers, drop
  thresholds. Independent criteria combine with AND; missing data never passes a strict criterion
  ("nejisté" list, no alert). Expired, past, priceless, mock, demo, search-link-only and sandbox (`official-test`) offers are excluded.
- Auto-generated Czech name (`autoName`) until the user edits it (`titleAuto`); summary sentence before saving.
- Events (`matching.ts`): target reached; price drop of the **same** offer id + same itinerary signature with
  a newer observation (default ≥ 10 % **and** ≥ 200 Kč per person); new match only when the watch has a price
  limit; "nejnižší cena destinace" only with ≥ 3 earlier like-for-like observations (same origin +
  destination); better connection (fewer stops, ≤ 5 % dearer); better dates for exact flights. Stable event
  keys, one event per destination and check, max 5 per check. Per-watch observations
  (`ruleObservations`, ≤ 150 per watch, cheapest kept when over the cap) are the like-for-like history; each
  records its price basis (fare / whole trip), and an edit that changes the basis never compares across it. An
  itinerary without flight details is not compared with one that has them.
- A watch from an intelligent search keeps the search's region, never wider: "Exotika" becomes the internal
  `long-haul` scope (no North Africa / Middle East); "Asie" / "Afrika" use the continent (can be narrower).
- Migration: storage stays `tripwise_watch` version 1 (additive optional fields only, so an older tab never
  resets the data); legacy rules are read as-is and never broadened (unknown date mode = unknown, invalid
  destination list falls back to the legacy destination). Favourites marked "Hlídat cenu" are still migrated
  once into exact-flight rules.
- Checks run only while Tripwise is open (/watchlist load, homepage, "Zkontrolovat nyní / vše") and compare
  with the already-loaded catalogue (`GET /api/discovery`, free). Zero paid requests; no background jobs,
  e-mails or push notifications. Extension points: `WatchRepository` (server storage), a notifier for events.

### Eurotrip

- `lib/eurotrip/*`: request parsing, eligibility rules (chronology, stay length, home airports never a stop,
  min hop 300 km, excluded routes), a beam-search `RoutePlanner` over an injected `EdgeProvider`
  (`SerpApiEdgeProvider` in production, recorded fixtures in tests), scoring into up to three cards
  (Doporučený / Nejlevnější / Nejlepší zážitek) and a cost estimate on top of the trip-cost profiles.
- One-way SerpApi engines (`lib/serpapi/oneWayService.ts`): Explore `type=2` to Europe for each stop,
  Calendar `type=2` for the flight home, Google Flights `type=2` only for a manual per-leg refresh.
  Capped by `EUROTRIP_MAX_CREDITS_PER_SEARCH` (6, hard max 10) on top of the shared budget.
- Results persisted in `.data/eurotrips.json` (72 h freshness, price history per leg); saved Eurotrips in
  localStorage `tripwise_eurotrips` (shown in Oblíbené). Watch rules of kind "eurotrip" are created from the
  detail page; price snapshots are not yet fed to the watch check automatically.
- Flexible search (2026-12-04): one shared defaults table (`lib/eurotrip/defaults.ts`) feeds the form,
  the request parser and the tests. Request = selected airports (departure **and** return), date mode
  (`next3` rolling window / `month` / `range`, the whole trip must fit), nights min–max (3–30),
  destinations min–max, optional required destination, style (soft ranking), min nights per stop (1–5),
  prefer direct (soft), optional strict flight budget per person incl. the flight home. Legacy
  `destinations: N` is read as `{min: N, max: N}`; old stored results and URLs keep working.
- Supported destinations = `EUROTRIP_MAX_CREDITS_PER_SEARCH − 2`, clamped to 2–6 (cap 6 → 2–4,
  cap 7 → 5, cap ≥ 8 → 6). The form and the API both enforce it.
- Planner: variable depth (one search covers e.g. 2–4 destinations), credit-aware beam width, credits
  reserved for the flight home, a branch is replaced only while no branch on that level was productive,
  complete routes are kept when credits run out (partial result, Czech message), pruning by stays, window,
  trip length, budget and return feasibility. Return airports: any combination of the selected airports
  (never an unselected one); a different return airport is shown with its ground-cost estimate.
- Departure-airport coverage is deterministic (`PRG, VIE, BTS, KTW, BRQ, OSR, PED`, filtered to the
  selection): at most `EUROTRIP_MAX_ORIGINS` paid first-leg Explore calls, cached Explore results are
  free; the UI reports searched / cached / not searched airports without credit wording.
- QA evidence: `docs/qa/eurotrip-flex-2026-12-04/` (fixture data, no live credits).

## Current Limitations

- Eurotrip: at the default cap (6) a 4-destination route uses most credits on depth, so breadth per level
  is small; Explore gives one (cheapest) date per destination and month, so home legs are coarse; in month
  mode the return may fall into the next month; style only re-orders results; not every selected
  departure airport is explored in one search (coverage note says which were).

- Catalogue persistence is a local JSON file — needs a writable file system and a single server
  instance; serverless/multi-instance hosting needs another `DocumentStore` implementation.
- No scheduled scans and no notifications: refresh is manual (MVP). Watching = price observations
  recorded when a scan or search re-finds the same trip.
- Without a Travelpayouts token the only priced source is the Ryanair unofficial fare finder (cheapest
  few destinations per origin/window), so the catalogue is biased towards Ryanair routes; prices are indicative.
- Favourites, preferences, saved searches and watches live in browser localStorage (per device, per browser).
- Watches only see what the catalogue already holds (scans + searches): a destination the scans never cover
  (e.g. Sri Lanka while long-haul Explore is empty) will not match, and prices are as old as the last scan
  (shown on every offer). No background monitoring and no notifications outside the open page.
- Trip cost estimate excludes food/entries; accommodation is a rough per-destination average.
- Booking.com parameters were verified manually on 2026-12-02 and can change.
- Wikimedia rate limits mean photos fill in gradually over several scans. Without a scan (no SerpApi
  credit): `DISCOVERY_DATA_DIR=<data dir> npx vite-node -c vitest.config.ts scripts/backfill-photos.ts`
  fills missing photos of catalogue destinations (paced, safe to repeat; `PHOTO_BACKFILL_RETRY_MISSING=1`
  also retries older "no photo" results). Airports unknown to the registry are named from the offer's
  city (backfill and scan); a missing Czech article falls back to English; when the article leads with a
  collage, the destination's Wikidata images (P18) are tried, with the same Commons licence/width check.
- Only the Asia and North America Explore areas are live-verified; Africa/Oceania ids are unverified, the
  Indian Ocean and Caribbean are narrowed from a parent area. "Jižní Amerika" has no scope yet (routes to
  North America). With 15 paid European steps per scan, long-haul steps run only when European ones are
  cached or skipped.
- Alternative return airports (open-jaw, `docs/OPEN_JAW.md`) are implemented but **off**
  (`OPEN_JAW_ENABLED=false`): the only live Google Flights one-way check (STN → several airports) returned
  no results. The same one-way Flights call backs Eurotrip's per-leg "Aktualizovat cenu" (not verified live).

## Next steps

1. Retry the `asia` scan on another day (2 credits); if Explore region areas stay empty, add a fallback (Google Flights to
   named hubs such as BKK, DPS, CMB, DXB, bounded by the scan cap) so long-haul discovery does not depend on Explore alone.
2. Re-check Google Flights one-way (`type=2`) on a popular route (e.g. PRG → BCN) before enabling open-jaw or
   relying on Eurotrip's per-leg refresh.
3. Feed stored Eurotrip price snapshots into the watch check.
4. Trim the homepage RSC payload (≈ 60 kB gzip with all offers and price history).
5. `DocumentStore` for multi-instance hosting before any public deployment.

## Safety Rules

See `docs/SAFETY_RULES.md`.
