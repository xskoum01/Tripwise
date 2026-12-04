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
last-minute (PRG, VIE), summer (PRG, VIE; skipped while July is beyond Explore's 6-month window).
A full refresh is ≤ 15 credits (`SERPAPI_MAX_CREDITS_PER_SCAN`) and usually less thanks to the 6 h cache.
Profiles can be refreshed individually in Nastavení. Scheduled refresh is prepared (token-protected,
`DISCOVERY_SCHEDULE_ENABLED=false` by default, no borrowing between allocations) but not enabled.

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
