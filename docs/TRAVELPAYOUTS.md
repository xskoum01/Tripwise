# Travelpayouts / Aviasales Data API

Supplementary, zero-cost flight-price source. **SerpApi stays the primary
provider**; Travelpayouts adds coverage (many more destinations and low-cost
carriers) as clearly labelled *indicative cached* prices. Benchmark and
evidence: [`docs/qa/travelpayouts-2026-12-05`](qa/travelpayouts-2026-12-05/README.md).

Legend: **[live]** = measured with the configured token on 2026-12-05 ·
**[docs]** = official documentation · **[inference]** = our reading, unverified.

## Access

- Free Travelpayouts account token, connected to the Aviasales program **[docs]**.
  `TRAVELPAYOUTS_API_TOKEN` in `.env.local` works **[live]** (140 + 9 benchmark
  requests, all HTTP 200 except one documented parameter error).
- Auth: `X-Access-Token` header **[docs][live]**. Tripwise never puts the token
  in a URL (`src/lib/travelpayouts/client.ts`), so it cannot leak through logs,
  errors, saved responses or the browser.
- Rate limits (per minute, since 14 Jun 2024) **[docs]**: v3 `prices_for_dates`,
  `grouped_prices`, `get_special_offers`, `search_by_price_range`, v1
  `city-directions` 600 · v3 `get_latest_prices`, v1 `cheap`/`calendar`, v2
  `latest`/`month-matrix` 300 · v1 `direct` 180 · v1 `monthly`, v2
  `week-matrix`/`nearest-places-matrix`, GraphQL 60. Response headers
  `x-rate-limit: 600`, `x-rate-limit-remaining`, `x-rate-limit-reset: 60` **[live]**.
  HTTP 429 when exceeded **[docs]**.
- Currency: `currency=czk` works, responses report `"currency":"czk"` **[live]**.
  `market=cz` accepted **[live]**.

## Endpoints

| Endpoint | Status | Tripwise use |
|---|---|---|
| `GET /aviasales/v3/prices_for_dates` | **supported, recommended** [docs]; 70/70 OK, 0.5–1.2 s [live] | the only endpoint used (adapter + discovery) |
| `GET /aviasales/v3/get_latest_prices` | supported [docs]; OK [live]; has `found_at` | not used (no times, no carrier) |
| `GET /aviasales/v3/grouped_prices` | supported, replaces v1 calendar/monthly [docs]; OK [live] | candidate for a price calendar |
| `GET /aviasales/v3/get_special_offers` | supported [docs]; 28 offers for 4 of 7 airports [live] | not used (few items, one-way) |
| `GET /aviasales/v3/search_by_price_range`, `get_popular_directions` | documented [docs] | not tested |
| `GET /v2/prices/month-matrix`, `week-matrix`, `nearest-places-matrix` | supported [docs]; OK [live] (`nearest` needs `limit` ≤ 7 in practice although docs say 20) | not used |
| `GET /v2/prices/latest`, `/v1/prices/cheap`, `/v1/prices/direct`, `/v1/city-directions`, `/v1/prices/calendar`, `/v1/prices/monthly` | legacy, "recommended to replace" by v3 [docs]; still answer [live] | not used |
| `GET /v1/airline-directions` | deprecated since 2022 [docs]; still answers [live] | not used |
| Price Map API, v2 special-offers XML | deprecated / absent [docs] | not used |
| `GET /data/{lang}/airports.json`, `airlines.json`, `cities.json`, `countries.json`; `/data/routes.json` | public, no token [docs][live]; 10 379 airports, 1 183 airlines, 64 964 routes (`routes.json` "not updated") | offline analysis only |
| Real-time Search API | separate product with strict rules (user-initiated searches, conversion quotas) [docs] | **not used** |

## What the data is (and is not)

`prices_for_dates` fields: `origin`/`destination` (city codes),
`origin_airport`/`destination_airport`, `price`, `airline`, `flight_number`,
`departure_at`, `return_at` (local time with offset), `transfers`,
`return_transfers`, `duration_to`, `duration_back`, `link`, `gate` **[docs][live]**.

- **Cached, not live.** Prices come from Aviasales users' searches. Docs say "last
  48 h" for this endpoint and "2–7 days" elsewhere **[docs]**; measured ticket age
  (from the link's `search_date`) median **4.4 days**, 21 % ≤ 2 days, 37 % ≤ 3 days,
  max 7.4 days **[live]**. Tripwise drops prices older than
  `TRAVELPAYOUTS_MAX_AGE_HOURS` (72 h).
- **No segments, no arrival time, no return carrier, no baggage** **[docs][live]**.
- `airline` = carrier of the first outbound flight **[inference from data]**.
- Price per **one adult**: every one of 6 049 observed links encodes one passenger
  **[live]**; the docs do not state it.
- `origin_airport` always equalled the requested airport for our seven airports
  **[live]**; `destination` is a city code for 30 % of tickets (MIL → MXP) **[live]**.
- Some itineraries are agency self-transfer combinations (e.g. Wizz Air Malta
  PRG → TIA → ARN) **[live]**.

## Normalisation rules (`src/lib/travelpayouts/normalize.ts`)

| Concern | Before | Now |
|---|---|---|
| Missing arrival time | departure time copied as arrival | no segments; arrival unknown ("—") |
| Missing connections | treated as direct | `stops` only from stated `transfers` + `return_transfers`; missing = unknown, `direct=false` |
| Baggage | `["backpack"]` assumed | omitted (unknown) |
| Passenger price | implicit | `passengers: 1`, `originalPrice` in response currency for 1 adult |
| Observation time | lost (looked freshly checked) | `sourceDataAt` = `found_at` or link `search_date` (day precision, start of day); unknown stays unknown |
| Return carrier | outbound carrier copied | not stated → no inbound segment, no carrier |
| Departure airport | requested airport | actual `origin_airport`; foreign airports dropped |
| Completeness | "complete" (default) | `price-only`, `priceStatus: cached`, `availabilityStatus: indicative` |
| Named destination | ignored (all destinations fetched) | `destination` parameter sent |

## Safeguards (`src/lib/discovery/sourcePolicy.ts`)

Travelpayouts is a *supplementary* provider:

1. Live calls run only in the existing fallback chain (SerpApi unavailable / too
   few results). Stored Travelpayouts offers (see "Discovery supplement") are
   added next to a flexible SerpApi answer at no cost (≤ 12, cheapest first).
   SerpApi routing, Explore/Flights/Calendar and credit caps are unchanged.
2. Never overwrites an offer another provider observed (catalogue merge).
3. Never raises watch "price drop" / "new low" alerts or the "lowest price of
   this flight" label — a re-served cached fare is not a measured decrease.
4. Never counts toward "the catalogue has enough, skip SerpApi".
5. Enters the shared catalogue only with `TRAVELPAYOUTS_CATALOGUE_ENABLED=true`
   **and** a known observation time; expiry counts from that observation.
6. An unavailable API (network, 401/403, 429, timeout) is an `error` provider
   result — the search continues with the other sources.

## Discovery supplement (manual, off by default)

`TRAVELPAYOUTS_DISCOVERY_ENABLED=true` + `TRAVELPAYOUTS_CATALOGUE_ENABLED=true`
enable **Administrace → Doplnit z Travelpayouts** (`POST /api/discovery/supplement`,
development builds only, like the rest of the admin):

- one `prices_for_dates` round-trip request per airport (all 7) and month
  (current + 2 following) = 21 free requests, sequential (250 ms apart);
- keeps only observations with a known time, ≤ `TRAVELPAYOUTS_MAX_AGE_HOURS`,
  departing ≥ 2 days ahead, ≤ 21 nights;
- per airport: the cheapest date of as many destinations as possible, then
  second dates (`…_PER_DESTINATION`, default 2), capped (`…_PER_ORIGIN`, default 20);
- stops at the first rejected token (401/403) or rate-limit (429) answer;
- weather and trip-cost enrichment as for scanned offers; merged under the
  safeguards above; cooldown 6 h (not after a run that failed outright);
  refused while a SerpApi scan holds the lock;
- never scheduled; the shared catalogue stays independent of personal preferences.

Justification (benchmark): 1 817 fresh (≤ 72 h) offers, 145 destinations and 322
routes the catalogue did not have.

## Eurotrip

Measured one-way coverage between European cities is good for major low-cost
pairs (BCN–LIS, MIL–BCN, LIS–MAD: 14–18 dates per month) and missing for
smaller ones (BUD–SPU: none); prices are 0–7 days old. Useful as a free hint for
candidate route selection; not reliable enough to price a chain. **Not
integrated**; the Eurotrip credit cap is unchanged.

## Terms and storage

- The Data API is meant for affiliate-program members; docs recommend it "to
  inform users and generate content pages" and to turn `link` into a partner link
  **[docs]**. The Affiliate Agreement licenses use "only for direct functional
  use" and requires the Partner ID on partner properties **[docs]**.
- No clause expressly permits or forbids **storing, caching or redistributing**
  Data API results; the Network Terms forbid uses not expressly permitted
  **[docs]**. Therefore persistent catalogue ingestion is **off by default** and
  meant for the personal/local catalogue only. Before a public deployment with
  stored Travelpayouts prices: confirm with Travelpayouts support and use
  partner (marker) links.
- Real-time Search API rules (conversion quotas, user-initiated searches) do not
  apply to the Data API; Tripwise does not use the Search API.

## Monetisation research (not activated)

See the benchmark report, section "Affiliate". Nothing is registered, no marker is
set, existing booking links (airlines, Google Flights) are unchanged.
