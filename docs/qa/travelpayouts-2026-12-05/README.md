# Travelpayouts Data API benchmark — 2026-12-05

Bounded live benchmark of the Aviasales Data API with the configured
Travelpayouts token, compared offline with a copy of the Tripwise catalogue
(250 offers, 94 destinations, 162 routes; SerpApi Explore/Flights + Ryanair).
**Zero SerpApi credits were used.**

Legend: **[live]** measured · **[docs]** official documentation · **[inference]**.

## Method

- `bench.mjs` — 140 sequential requests (450 ms apart, ≤ 130/min vs the 600/min
  limit), token only in the `X-Access-Token` header. Raw responses were kept
  outside the repository; `request-log.json` lists status, time and size.
  9 more requests tested Eurotrip-style one-way pairs.
- Airports: PRG, VIE, PED, BRQ, OSR, BTS, KTW. Departure months: 2026-12,
  2027-01, 2027-02 (next three months) and 2027-07 (summer).
- `prices_for_dates` round trip (28 requests), one-way (28), direct-only (14);
  `get_latest_prices` v3 + `prices/latest` v2 (14); v1 cheap / direct /
  city-directions, special offers (28); calendars for PRG–BCN, VIE–TFS,
  KTW–AGP (13); airline directions for 9 low-cost carriers (9); metadata (5).
- `analyze.mjs` → `analysis.json`. Long-haul = > 3 500 km (airport coordinates
  from `airports.json`).

## Endpoints [live]

All 139 data requests returned HTTP 200; the only failure was
`nearest-places-matrix` with `limit=20` ("maximum allowed value is 7", the docs
say 20). Median latency 0.3–0.7 s, p90 ≤ 1.2 s. `prices_for_dates` answered 23 of
28 round-trip requests with data (PED/BRQ/OSR months are often empty).

## Coverage by departure airport (round trip `prices_for_dates`, 4 months)

| Airport | RT offers | OW offers | Destinations | Countries | Airlines | Depart dates | ≤ 3 500 km | Long-haul | Direct share | Cheapest RT (Kč) | Catalogue destinations |
|---|---|---|---|---|---|---|---|---|---|---|---|
| PRG | 1 895 | 116 | 194 | 71 | 61 | 112 | 132 | 62 | 34 % | 866 | 73 |
| VIE | 2 060 | 117 | 233 | 94 | 65 | 111 | 141 | 92 | 33 % | 736 | 66 |
| PED | 1 | 10 | 6 | 6 | 1 | 1 | 6 | 0 | 100 % | 3 246 | 2 |
| BRQ | 12 | 24 | 21 | 16 | 3 | 11 | 20 | 1 | 17 % | 1 097 | 2 |
| OSR | 9 | 29 | 22 | 19 | 3 | 8 | 18 | 4 | 55 % | 1 266 | 2 |
| BTS | 826 | 106 | 125 | 55 | 7 | 96 | 90 | 35 | 33 % | 677 | 8 |
| KTW | 342 | 86 | 86 | 41 | 11 | 88 | 63 | 23 | 44 % | 736 | 9 |

By month (round trip): Dec 2 178 offers / 213 destinations / 27 dates; Jan 2 175
/ 203 / 31; Feb 887 / 159 / 28; Jul 321 / 82 / 30 — summer is thin because
few users search that far ahead.

## Coverage by airline

86 carriers in total. Watched low-cost carriers (all codes of the group):

| Airline | Codes | RT | OW | Destinations | Airports | Cheapest | Direct RT routes | …not in catalogue |
|---|---|---|---|---|---|---|---|---|
| Wizz Air | W6/W4/W9/5W | 1 122 | 120 | 141 | PRG, BTS, KTW | 327 | 61 | 55 |
| Ryanair | FR/RK/AL/RR/MW | 1 120 | 256 | 142 | all 7 | 362 | 90 | 35 |
| Pegasus | PC | 893 | 1 | 83 | PRG, VIE, BTS | 2 387 | 5 | 5 |
| easyJet | U2/EC/DS | 99 | 18 | 43 | PRG, VIE | 374 | 9 | 6 |
| Smartwings | QS | 93 | 6 | 30 | PRG, BRQ, OSR | 2 076 | 19 | 11 |
| Vueling | VY | 32 | 2 | 7 | PRG, VIE | 1 727 | 2 | 0 |
| Norwegian | DY/D8 | 12 | 2 | 5 | PRG | 1 863 | 2 | 0 |
| Eurowings | EW | 9 | 2 | 6 | PRG, VIE | 1 586 | 4 | 3 |
| Volotea | V7 | 2 | 0 | 2 | PRG | 3 646 | 1 | 0 |

Other large contributors: AJet (500), Austrian (247), Air Serbia (210), LOT
(133), Turkish (107), SunExpress (102), Lauda Europe (56).

## European vs long-haul

Of 310 destinations seen, ~200 are within 3 500 km; long-haul destinations per
airport: PRG 62, VIE 92, BTS 35, KTW 23. Long-haul offers almost always have
connections and are priced for long stays (e.g. PRG–LAX 28 743 Kč, EI, 1 stop).

## Incremental value vs the catalogue

| | Catalogue | Travelpayouts (all ages) | ≤ 72 h old | ≤ 48 h old |
|---|---|---|---|---|
| Unique RT offers | 250 | 5 145 | 1 817 | 987 |
| Destinations | 94 | 310 | 216 | 180 |
| New destinations | – | 222 (128 Europe, 94 long-haul) | 145 | 114 |
| New routes (origin → airport) | – | 513 | 322 | 237 |

Exact same trips (route + dates) in both: 7; Travelpayouts was cheaper in 5
(median ratio 0.97), e.g. VIE–MXP 5.–7. 12. 2 166 Kč (TP, FR, found 2. 12.) vs
2 627 Kč (Ryanair fare finder); PRG–CIA 22.–24. 1. 1 131 Kč (TP) vs 1 046 Kč
(Explore). 37 catalogue routes have no Travelpayouts price at all — the sources
complement each other.

### Concrete fresh examples (direct, found ≤ 72 h before the run, destination not in the catalogue) [live]

| Route | Dates | Price / os. | Airline | Found |
|---|---|---|---|---|
| BTS → Sarajevo (SJJ) | 7.–14. 1. 2027 | 897 Kč | Wizz Air | 4. 12. |
| BTS → Palermo (PMO) | 10.–13. 12. 2026 | 919 Kč | Wizz Air | 4. 12. |
| BTS → Kišiněv (RMO) | 18.–25. 1. 2027 | 1 023 Kč | Wizz Air Malta | 3. 12. |
| BTS → Varšava (WAW) | 11.–13. 2. 2027 | 1 049 Kč | Wizz Air | 5. 12. |
| BTS → Skopje (SKP) | 13.–16. 1. 2027 | 1 087 Kč | Wizz Air | 4. 12. |
| VIE → Agadir (AGA) | 14.–23. 12. 2026 | 1 287 Kč | Ryanair | 4. 12. |
| VIE → Vilnius (VNO) | 29. 1.–7. 2. 2027 | 1 294 Kč | Ryanair | 4. 12. |
| BTS → Jerevan (EVN) | 6.–27. 2. 2027 | 1 329 Kč | Wizz Air | 5. 12. |
| PRG → Londýn Luton (LTN) | 18.–24. 1. 2027 | 1 464 Kč | Wizz Air UK | 4. 12. |
| VIE → Kolín n. R. (CGN) | 26.–28. 2. 2027 | 1 977 Kč | Ryanair | 5. 12. |
| KTW → Fuerteventura (FUE) | 14.–16. 12. 2026 | 2 144 Kč | Wizz Air | 5. 12. |
| BTS → Baku (GYD) | 30. 1.–24. 2. 2027 | 2 181 Kč | Wizz Air | 3. 12. |

These are cached observations, not availability checks.

## Data quality and freshness [live]

- Age (link `search_date`): median 4.4 days, 1 % ≤ 1 day, 21 % ≤ 2 days, 37 % ≤ 3
  days, 9 % > 7 days, max 7.4 days. `get_latest_prices` `found_at`: median 3.4
  days. The docs' "48 h" does not hold for this account/market.
- 100 % of tickets carry `transfers`/`return_transfers`; 0 % arrival times,
  return carriers or baggage. 48 different agencies (`gate`).
- `destination` is a city code for 30 % of tickets; the same Wizz Air UK flight
  times appeared under LGW and LTN — city-level ambiguity exists.
- Destinations include routes Tripwise would not recommend without a check
  (multi-stop self-transfers, Russian airports via Istanbul).
- Small airports (PED, BRQ, OSR) have very little data.

## Eurotrip (one-way) [live]

Inter-European one-way pairs, February 2027: BCN–LIS 16 dates (min 482 Kč),
MIL–BCN 15 (412 Kč), LIS–MAD 14 (558 Kč), ATH–IST 13 (1 081 Kč), PAR–AMS 18
(1 036 Kč), ROM–ATH 5, NAP–PMO 4, BUD–SPU 0. Mostly direct low-cost fares, ages
up to 7 days. Useful as a free *route-existence and price-level hint* for
candidate selection; not reliable enough to price a booked chain. Not
integrated (see `docs/TRAVELPAYOUTS.md`).

## Affiliate (research only, nothing activated)

See [`AFFILIATE.md`](AFFILIATE.md): programs, commissions, approval, deep links,
tracking identifiers and compatibility with the current booking links.
