# Ignav — flight-fare API

Docs: https://ignav.com/docs · OpenAPI: https://ignav.com/api/openapi.json · Terms: https://ignav.com/terms

## What Tripwise uses

| Endpoint | Use | Result in Tripwise |
|---|---|---|
| `POST /fares/cheapest-dates` | one 31-day calendar for the requested stay length | `ignav-calendar`: **price-only** estimates (`priceStatus: estimated`) |
| `POST /fares/round-trip` | exact search for the chosen dates | `ignav`: **complete** itineraries (segments, flight numbers, local times; `priceStatus: live` when Ignav says `verified`) |
| `POST /fares/booking-links` | **not used** | see "Booking links" below |
| `POST /fares/one-way` | not used by the adapter (benchmarked only) | — |

Code: `src/lib/ignav/` (config, client, pure normalisation) and `src/lib/search/adapters/ignavAdapter.ts`.

### Routing (SerpApi unchanged)

- Ignav is in the **fallback chain** next to Travelpayouts: it runs only when SerpApi is unavailable, blocked by its credit caps, or returned fewer than 3 results of the requested length. It never replaces SerpApi and never consumes SerpApi credits.
- Only **interactive searches with a specific destination**. Discovery scans, automated runs and flexible "anywhere" searches never call Ignav, since Ignav has no Explore-style endpoint.
- Per search, at most `IGNAV_MAX_REQUESTS_PER_SEARCH` requests (default 3):
  1. Flexible dates: one calendar request for the target stay. This is the same job (`routeJob`) the SerpApi Calendar optimiser would run.
  2. Exact round-trip search for the cheapest calendar date, one request per origin × destination route, until the cap is reached.

  Exact dates in the wish skip the calendar.
- Calendar dates priced above 3× the cheapest date are dropped. These are absurd multi-stop fares; live example: OSR→STN 414 vs 51 004 CZK. Of the remaining dates, at most 3 not already answered by an exact search are kept as estimates.

### Semantics

- **Currency:** the market currency returned by Ignav. Market `CZ` returns CZK.
- **Passengers:** Ignav prices the whole party. `originalPrice` keeps the party total with `passengers`; `totalPrice` is per person, the same as SerpApi Flights.
- **Observation time:** `sourceDataAt` is Ignav's `observed_at`. In the benchmark it was within 1 s of the response, so prices are live searches, not a cache.
- **Links:** the Google Flights search for the route and dates (`buildGoogleFlightsUrl`).
- **Price kind:**
  - Complete itineraries are "Aktuální cena" (`priceKindOf` → `current`), like SerpApi Flights.
  - Calendar dates stay "Orientační".
- **Storage:** the terms allow retaining and redistributing returned flight data, so no catalogue admission gate is needed.

### Configuration (opt-in)

```
IGNAV_API_KEY=...            # X-Api-Key header only; never logged, never in URLs or the browser
IGNAV_ENABLED=true           # default false — a key alone does not enable it
IGNAV_MARKET=CZ              # default CZ
IGNAV_MAX_REQUESTS_PER_SEARCH=3   # 1–6
IGNAV_TIMEOUT_MS=20000
```

Pricing ([dok]): 1 000 one-time free requests, then $2 per 1 000 successful requests. Failed requests (4xx/424) are not billed. HTTP 402 means billing is required and 429 means the spend limit was reached; the adapter reports an error and the search continues with the other sources.

### Booking links: not used

All 4 tested links were airline-direct:

| Airline | Link | Problem |
|---|---|---|
| Wizz Air | `wizzair.com/cs-cz/booking/select-flight/…` | carries a Google `gclid` / `gclsrc=gf` click token |
| easyJet | `easyjet.com/deeplink?…` with flight numbers | carries a Google `gclid` / `gclsrc=gf` click token |
| Smartwings | `http://www.smartwings.com/cs/?gclid=…` | bare homepage over HTTP |
| Ryanair | `trip/flights/select` with flight numbers (`specificity: exact_flight`) | none, but the existing Ryanair link already does this |

- The click tokens make the Wizz Air and easyJet links session-bound redirects, which are not stable to store.
- The Smartwings homepage is not a deep link.
- Under the PR #46 rule (only hand-verified links), none adds a verified link Tripwise does not already have. Each lookup would also cost an extra request.

## Benchmark — 5 Dec 2026 (market CZ, 1 adult)

**Requests:** 25 of the allowed 30 (23 benchmark and 2 app QA). None of these used SerpApi credits.

- **Errors:** 1 wrong path (`route_not_found`, not billed) and 1 client timeout at 90 s (round trip BTS→LON metro code, presumably not billed).
- **Latency:**
  - Successful requests: median 2.0 s, max 13 s.
  - App QA (PRG→LCA, 3 nights in February, 2 travellers, SerpApi blocked): calendar plus round trip took 13.4 s. The search showed Wizz Air 2 508 Kč per person (party total 5 016 Kč) as "Aktuální · ověřeno právě teď" and 2 further dates. The catalogue stored 2 complete itineraries and 3 calendar estimates, each with its own observation time.

### Calendar (`cheapest-dates`, 31 departure dates, 3-night stay)

| Route | Priced dates | Cheapest | Notes |
|---|---|---|---|
| PRG–FCO | 31/31 | 1 538 Kč | Wizz Air / Smartwings |
| PRG–LGW | 31/31 | 1 688 Kč | Wizz Air, easyJet, Smartwings — not in the catalogue |
| PRG–LCA | 31/31 | 2 508 Kč | catalogue: only a 9-night Explore price |
| KTW–LTN | 22/31 | 1 689 Kč | Wizz Air — not in the catalogue |
| BTS–LON | 22/31 | 1 000 Kč | catalogue: 1 Ryanair STN offer at 3 505 Kč |
| BRQ–STN | 6/31 | 1 100 Kč | Ryanair flies few days a week |
| OSR–STN | 0/31 | — | a fixed 3-night stay does not match the flight days |
| PED–AGP | 0/31 | — | as above |
| OSR–STN one-way | 11/31 | 413 Kč | 4 real dates; the rest are 30 000–58 000 Kč multi-stop outliers |
| PED–AGP one-way | 10/31 | 730 Kč | |

The calendar price matched the exact search on every route checked:

| Route | Calendar | Exact search |
|---|---|---|
| KTW–LTN | 1 689 | 1 689 |
| PRG–LCA | 2 508 | 2 508 |
| PRG–LGW | 1 688 | 1 688 |
| BRQ–STN | 1 100 | 1 098 |
| OSR–STN | 414 | 413 |

### Exact searches (`round-trip` / `one-way`)

- **Volume:** 72 itineraries from 7 successful requests, about 10 per request. All had full segments, flight numbers, local and UTC times, aircraft and verified prices. No itinerary had a `bags` field.
- **Carriers:**
  - Low-cost: Wizz Air, Smartwings, easyJet, Ryanair, Vueling.
  - Network carriers: SWISS, Lufthansa, Austrian, Air Serbia, LOT, Condor and others.
- **Price check (PRG–FCO 4–8 Feb):**
  - Wizz Air 1 688 Kč, identical to the SerpApi Flights offer in the catalogue.
  - Smartwings 3 478 Kč vs 3 184 Kč in the catalogue, 2 days older.

  The data behaves like Google Flights: same fares, and the booking links carry Google click tokens. It adds no inventory beyond SerpApi Google Flights. The gains are credits, completeness and freshness.

### Against the existing catalogue

The catalogue has 252 offers:

- Median age of the last check: 42 h.
- Complete itineraries: 46 %.
- Carriers: 146 Ryanair, 3 Wizz Air, 2 Smartwings, 9 easyJet.
- Regional airports (BRQ, OSR, PED, KTW, BTS): Ryanair only.

What Ignav added:

- **New routes:**
  - KTW–LTN Wizz Air, 1 689 Kč.
  - PRG–LGW: Wizz Air 1 688, easyJet 2 062, Smartwings 3 763 Kč.
  - BTS–London from 1 000 Kč.
- **Exact itineraries** for routes where the catalogue had only price-only offers: PRG–LCA Wizz Air 2 508 Kč, 14–17 Feb.
- **Prices observed live** instead of up to days old.

### Limitations

- Same data as Google Flights: no new carriers compared with SerpApi Google Flights.
- The calendar needs a fixed stay length. Routes served a few days a week (OSR, PED) can return 0 dates for a given stay.
- Calendar prices with any number of stops include absurd multi-stop outliers. The adapter filters them.
- Metro codes (e.g. `LON`) can be slow: one request timed out after 90 s. The adapter only sends concrete airport codes from the parsed wish.
- No Explore-style "anywhere" endpoint: flexible discovery still needs SerpApi Explore or Travelpayouts.
- Baggage allowances were absent in every response.
