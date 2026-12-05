# SerpApi integration (Google Travel Explore + Google Flights)

SerpApi is Tripwise's primary flight data provider. Two adapters plug into the
existing provider architecture:

| Adapter | Engine | Used for | Data quality |
|---|---|---|---|
| `serpapi-explore` | `google_travel_explore` | flexible wishes ("kamkoli k moři v lednu"), discovery catalogue | **price-only**: destination, round-trip dates, price, airline, stops — no times or flight numbers |
| `serpapi-flights` | `google_flights` | a specific destination ("do Říma"), "Aktualizovat cenu" on the trip detail, booking options | **outbound-only** after the first call, **complete** after the `departure_token` call (times, flight numbers, both legs) |

## Live benchmark (2026-12-03, Free plan)

11 paid searches (limit was 15). Account API before: 250 left; after: 239 left.

| # | Request | Result | Time |
|---|---|---|---|
| 1 | Explore PRG → Europe (`arrival_area_id=/m/02j9z`) | 79 destinations, 47 priced; Ryanair 13, easyJet 6, Lufthansa 3, Aegean 3, Air Serbia 3, Smartwings 1, Volotea 1; 6–9-night trips; cheapest BGY 876 Kč, KRK 974 Kč, CIA 1 031 Kč | 6.0 s |
| 2 | Explore VIE → Europe | 79 / 47 priced; Ryanair 22, Austrian 10, Jet2 2, Norwegian 2; KRK 754 Kč, BGY 779 Kč, NAP 852 Kč | 11.1 s |
| 3 | Explore PED (anywhere) | 4 destinations, 2 priced (Ryanair ALC 1 606 Kč, AGP 1 668 Kč) | 13.4 s |
| 4 | Explore BRQ (anywhere) | 64 destinations, **1 priced** (Ryanair STN 911 Kč) | 28.8 s |
| 5 | Explore PRG,VIE,BTS weekend | 54 priced, 2-night trips, Ryanair/easyJet/Wizz Air — **origin airport per destination not returned** | 17.8 s |
| 6 | Flights PRG→FCO 15.–21. 1. 2027 | 9 options; Wizz Air W4 6136 1 538 Kč, Smartwings QS 1008 3 480 Kč, KLM/Lufthansa/SWISS connections; price insights (typical 1 550–3 350 Kč) | 7.9 s |
| 7 | Flights VIE→AGP 12.–19. 2. 2027 | Ryanair FR 590 3 102 Kč, Austrian/Brussels connections | 2.9 s |
| 8 | Flights PRG,VIE→FCO | multi-origin works, origin per option (VIE Ryanair 996 Kč, PRG Wizz 1 538 Kč) | 3.1 s |
| 9 | `departure_token` (return legs) | W4 6135 FCO→PRG + `booking_token` | 4.5 s |
| 10 | `booking_token` (booking options) | Wizz Air (airline) 1 538 Kč, Gotogate, Mytrip — POST redirect via `google.com/travel/clk/f` | 2.2 s |
| 11 | Explore PRG→AGP (specific arrival) | cheapest dates 15.–24. 3. + 3 flights (Ryanair 2 481 Kč, SWISS, Smartwings), no times | 21.0 s |

Findings:
- Currency `CZK` works natively; prices are per search (total for all adults).
- Low-cost coverage is good (Ryanair, Wizz Air, easyJet, Smartwings, Volotea, Jet2, Norwegian).
- Regional airports: PED and BRQ have very few priced destinations in Explore — Google simply has few routes.
- Explore can't express exact nights: only weekend / 1 week / 2 weeks, and only the next 6 months.
- Booking links are POST redirects through Google (no plain URL); Tripwise renders them as forms.
- Additional live validation after implementation (UI): flexible search 1 credit / 8.2 s; specific search 2 credits / 5.7 s; specific + flexible dates 3 credits; detail refresh 2 credits / 7 s; booking options 1 credit / 3 s; discovery profile "Víkendy" 2 credits.

## Search routing

1. **Catalogue reuse** — fresh/aging catalogue offers matching the request (origins, dates, nights,
   destination, type, weather, budget) are served without any paid call (≥ 6 for flexible, ≥ 1 complete
   for specific). "Hledat naživo" forces a live search.
2. **SerpApi** — `serpapi-flights` when the wish names a city (Czech declension parser,
   `lib/search/destinationParser.ts`), otherwise `serpapi-explore` (Europe by default, beaches interest
   for "k moři", country areas for "v Itálii" etc.).
   - Explore: one search per departure airport (max `SERPAPI_EXPLORE_MAX_ORIGINS`), parallel; nights are
     widened to the nearest Explore bucket and the user is told so.
   - Flights: exact dates (advanced filters) → Google Flights; otherwise one Explore lookup for the
     cheapest dates of the month → Google Flights for those dates. The best option's return leg is
     resolved via `departure_token`; the rest stay `outbound-only` and are labelled.
3. **Fallback** — the existing providers (Ryanair unofficial, Travelpayouts, Kiwi, Skyscanner, Duffel)
   run only when SerpApi is unavailable, blocked by budget, failed, or returned < 3 results. When the
   quota is exhausted, matching stored catalogue offers are shown too.

Airline search links (free) always run. Providers are no longer all called at once.

## Discovery profiles

`lib/discovery/serpapiProfiles.ts` — one Explore search per profile × airport:
cheap-europe (PRG, VIE), weekend (PRG, VIE), beach (PRG, VIE), warm (PRG), regional (BRQ, PED, KTW, BTS),
last-minute (PRG, VIE), summer (PRG, VIE; skipped while July is beyond Explore's 6-month window), plus the
rotated long-haul profiles described under "Worldwide discovery".
A full refresh is ≤ 15 credits (`SERPAPI_MAX_CREDITS_PER_SCAN`) and usually less thanks to the 6 h cache.
Profiles can be refreshed individually in Nastavení. Scheduled refresh is prepared (token-protected,
`DISCOVERY_SCHEDULE_ENABLED=false` by default, no borrowing between allocations) but not enabled.

**Step yield and deferral (2026-12-04, `lib/discovery/stepYield.ts`).** Every SerpApi discovery step now records
what it returned in `stepYield` in the catalogue state: credits charged, cache hits, real offers, added / updated
offers and new destinations, last 6 runs per step. A full scan defers a step only after **3 consecutive paid,
non-failed runs with at most 1 offer each** (live: BRQ priced 1 of 64 destinations). A deferred step still runs at
least every 72 h, one productive run resets it, and cached or failed runs never count. An explicit profile refresh
ignores deferral. The per-scan cap is unchanged, so deferral only ever spends less. The scan summary lists deferred
steps as skipped, with the reason, and reports `charged` / `added` / `updated` per step.
Simulated benchmark (`lib/discovery/__tests__/benchmark/discoveryEfficiency.test.ts`, 8 scans every 12 h, measured
yields where known): 115 instead of 120 credits for the same 258 unique offers. Only 3 instead of 8 credits went to the
1-offer step. Simulated re-confirmations outnumber new offers about 8:1 after the first scan, so repeated full scans
mostly refresh known prices: scan frequency is the main cost lever, not the profile list.

## Worldwide discovery (long-haul)

Live probes 2026-12-04 (3 credits, responses stored as replay fixtures in
`src/lib/search/__tests__/fixtures/recorded/explore-{world,asia,namerica}-*.json`):

| Request | Result |
|---|---|
| Explore PRG, **no area**, 2 weeks | 67 destinations, 12 priced — all Europe/Turkey. "Anywhere" never surfaces long-haul. |
| Explore PRG, `arrival_area_id=/m/0j0k` (Asia) | 99 / 31 priced: Dubai 5 937, Bangkok 12 410, Phuket 12 916, Bali 17 960, Tokyo, Seoul … Maldives listed but unpriced. Junk: departures *today* with absurd prices (Macao 105 767, Yekaterinburg 128 450). |
| Explore VIE, `arrival_area_id=/m/059g4` (North America) | 52 priced incl. Mexico and the Caribbean (Cancún 16 546, Punta Cana 17 679). MIA returned twice (Miami + Fort Lauderdale). |

**Reliability (Phase 4, 2026-12-05)**: the same Asia request answered "Fully empty" for PRG and VIE at
09:21 UTC on 2026-12-04 but worked at 03:32 that day and again on 2026-12-05 with both `hl=cs` (22 priced)
and `hl=en` (50 priced). Empties are transient provider answers (and billed); the language is not the cause,
so `hl` stays `en`. The `asia` scan then added 56 long-haul offers for 1 credit. Calendar returned nothing
for PRG–CMB (14 nights), Flights PRG–BKK returned 12 complete itineraries plus `price_insights` — exact-date
Flights is the long-haul seed engine. Details: `docs/qa/phase4-2026-12-04/`.

**Region area ids** (`lib/serpapi/exploreAreas.ts`). SerpApi documents only Europe `/m/02j9z` and
country examples; the others are Google Knowledge Graph ids.

| Scope (wish words) | Area used | Verified | Narrowed to |
|---|---|---|---|
| `asia` (Asie) | `/m/0j0k` | yes | Asia, Middle East, Indian Ocean |
| `southeast-asia` (jihovýchodní Asie) | `/m/0j0k` (own id `/m/073q1` unverified) | parent yes | Asia |
| `indian-ocean` (Indický oceán) | `/m/0j0k` | parent yes | Indian Ocean |
| `middle-east` (Blízký východ) | `/m/0j0k` (own id `/m/04wsz` unverified) | parent yes | Middle East |
| `exotic` (exotika) | `/m/0j0k` | yes | all long-haul regions |
| `north-america` (do Ameriky, USA) | `/m/059g4` | yes | North America + Caribbean |
| `caribbean` (Karibik) | `/m/059g4` (own id `/m/0261m` unverified) | parent yes | Caribbean (incl. Cancún) |
| `africa` (Afrika) | `/m/0dg3n1` | **no** | Africa, Indian Ocean |
| `oceania` (Austrálie) | `/m/05nrg` | **no** | Oceania |

`EXPLORE_REGION_AREAS="caribbean=/m/0261m,middle-east=/m/04wsz"` switches a scope to another id.
Named places with an airport ("Thajsko", "Srí Lanka", "Bali", "Dubaj", "Maledivy", "Zanzibar",
"Mauricius", "Omán", "Japonsko", "Mexiko", "do New Yorku") go to Google Flights as specific routes.

**Plausibility filter** (`lib/serpapi/exploreSanity.ts`, every Explore response): drop items departing
sooner than `SERPAPI_EXPLORE_MIN_LEAD_DAYS` (2) days, priced above 3 × the median of the same response
(needs ≥ 5 priced items) or above `SERPAPI_EXPLORE_MAX_PRICE` (60 000 Kč). Explore keeps one entry per
airport + dates (MIA once). Prices stay indicative, price-only.

**Long-haul profiles** (PRG, VIE; soft budgets are for ranking/highlighting only — discovery never filters
by budget): Asie a Indický oceán (10–21 nocí, 16 000 Kč; the Indian Ocean has no reliable area of its own,
the Asia area contains it), Blízký východ (4–8, 7 000), Severní Amerika (7–14, 14 000), Karibik (10–16,
18 000). "Dálky kamkoli" (Explore without area) exists but is off unless listed in
`DISCOVERY_SERPAPI_PROFILES` — the probe showed it returns Europe.

**Rotation** (`lib/discovery/profileRotation.ts`): a full scan runs all European profiles first, in their
usual order, then at most `DISCOVERY_LONG_HAUL_STEPS_PER_SCAN` (2) long-haul profile × airport steps, least
recently scanned first (`stepHistory` in the catalogue file; older files simply lack it). Everything shares
the per-scan cap `SERPAPI_MAX_CREDITS_PER_SCAN` (15): when the European steps spend all 15 credits, the
long-haul steps are skipped (and stay first in the rotation); they run when European steps are cached or out
of Explore's window (e.g. July). Refreshing named profiles from Nastavení runs exactly those profiles.

## Credit budget

- Free plan: 250 searches / month (verified via Account API). Only successful, non-cached searches count.
- Allocation (env-configurable): discovery 120, interactive 60, accommodation 40, testing/reserve 30.
- Rules (`lib/serpapi/budget.ts`): global remainder must stay above the reserve (30); daily limit 30;
  hourly 40; per category; manual actions may borrow unused allocation of other categories; per action
  caps (search 3, detail refresh 2, booking 3, scan 15).
- The ledger (`.data/serpapi-usage.json`) counts conservatively; the free Account API snapshot
  (cached 10 min) reconciles the real remainder. Shown in Nastavení → "Google Flights přes SerpApi".
- Local response cache (`.data/serpapi-cache/`): Explore 6 h, Flights 60 min, booking 20 min; identical
  concurrent requests are deduplicated (double clicks cost one credit).

### Hard credit enforcement (2026-12-04, Phase 4)

- **Reserve before send.** Every paid request reserves one credit of its per-action `CreditBudget` *before* it is sent
  (`tryReserve`, synchronous) and settles it afterwards: `commit` when SerpApi bills, `release` when it provably does
  not. Previously the cap was only *checked* before sending and *charged* after the response, so parallel requests
  (Explore per origin, `Promise.all` in the adapters) could all pass the check for the last credit.
- **Global limits count requests in flight.** The client keeps a pending counter that `checkBudget` treats as spent
  (monthly remainder, reserve, daily, hourly, category). "Check + reserve" and "record + release" run under one
  in-process lock, so concurrent requests are checked one after another. `budgetSummary()` includes pending credits
  (Eurotrip's per-search cap is derived from it).
- **Billing semantics** (Account API reconciliation 2026-12-04: `this_month_usage` 73 = 64 at 09:10 + 9 ledger charges
  after, 3 of them "Fully empty"): an empty but successful search **is billed**; HTTP errors and processed errors are
  free; a **timeout is counted as charged** (SerpApi finishes the search after the client gave up); a network failure
  before the request reached SerpApi is free. Tripwise cache hits and shared in-flight requests cost nothing and are
  logged separately (`tripwise-cache`).
- **One cap per search.** The search's budget is created before the catalogue check, so a catalogue-served search
  whose date optimiser still pays for a calendar lookup shares the same per-search cap.
- The documented "Eurotrip live validation used 7 credits" were **two** searches (3 + 4 credits, ledger 04:06–04:08 and
  08:28); the largest single Eurotrip search used exactly its cap of 6 (09:12–09:13). The planner calls the provider
  sequentially; the race existed in the shared client (parallel Explore origins, offer refresh enrichment).
- Regression tests: `lib/serpapi/__tests__/client.test.ts` ("hard credit enforcement") — 10 concurrent requests on a
  cap of 6 send exactly 6; a cap of 1 with two parallel origins sends 1; concurrent requests cannot pass the daily
  limit or the reserve; errored requests release, empty ones are charged, timeouts are charged. On the previous client
  6 of these tests fail.

### Search telemetry

`lib/telemetry/*`, stored in `.data/search-telemetry.json` (last 1 000 events + monthly totals per kind; disable with
`TELEMETRY_ENABLED=false`). One event per user action:

| Kind | Recorded |
|---|---|
| search | constraint **categories** (never the wish text or values), served from (catalogue / catalogue+calendar / provider / cache / fallback / none), catalogue matches, shown results, completeness, destinations, paid credits, provider requests and cache hits of the whole action (shared budget meter), duration, empty-result reason, provider failure code |
| eurotrip | selected airports, destination and night ranges, airports searched / cached / skipped, complete routes, partial routes evaluated, credit cap, credits, cache hits, termination reason |
| discovery | steps, skipped steps, new / updated offers, new destinations, duplicate (cache-replayed) observations, countries, long-haul offers, credits, cache hits |
| watch | evaluated rules, matching offers, new events, duration — reported by the browser (numbers only, validated), always 0 credits |

`GET /api/telemetry` returns the aggregate (catalogue-only rate, cache-hit rate, average paid credits per kind, empty
reasons). No identities, no IP, no free text. A hosted deployment swaps the `DocumentStore` like the catalogue.

### Eurotrip credits

- One Eurotrip search: ≤ `EUROTRIP_MAX_CREDITS_PER_SEARCH` (default 6, hard max 10), further limited by the
  global reserve and the daily limit; category "interactive", manual. Typical: 2 stops from 1 airport ≈ 5,
  from 2 airports ≈ 6. Credits are allocated per stage (reserve for later stops and the flight home).
- "Aktualizovat cenu" on a leg: 1 Google Flights one-way search (0 when cached).
- Identical requests hit the Tripwise cache (Explore 6 h) and in-flight dedup.

## Security

- `SERPAPI_API_KEY` is read only on the server (`lib/serpapi/client.ts` refuses to load in a browser).
- The key appears only in the outgoing request URL; errors are sanitised, cached responses drop
  `search_parameters`, `serpapi_link` and API endpoints. Only public `google.com/travel` links reach the UI.
- Verified after build: the key is absent from `.next/static`, `src` and `docs`; `.env.local` and
  `.data/` are git-ignored. Unit tests assert the key never appears in errors, ledger or cache.

## Unresolved terms / before public production

Read https://serpapi.com/legal in full (our automated review only obtained a partial summary). Open points:
- **Redistribution**: the terms reportedly restrict reproducing or exploiting "any portion of the
  Service" without written permission. Whether showing derived prices to other users is allowed is
  unclear — ask SerpApi before making Tripwise public.
- **Liability ("U.S. Legal Shield")** reportedly applies only to paid plans above Developer and not to
  how the data is used.
- **Local caching/storage** duration is not addressed; SerpApi itself keeps search data 31 days.
- **Google's own terms** for Google Flights / Travel data were not reviewed.
- Automated/scheduled use limits are not addressed — keep scheduling disabled until clarified.
Until then: personal / private use only.

## Search intelligence

Duration policy, Czech trip-length semantics and the Google Flights Calendar date optimiser (on for interactive search, off for discovery)
(`google_flights_calendar`) are described in [SEARCH_INTELLIGENCE.md](SEARCH_INTELLIGENCE.md).
