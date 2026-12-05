# Phase 4 — live data, intelligence validation and real-world reliability (2026-12-04 / 05)

Authorised: at most **20 paid SerpApi credits** in total, no global-limit increase, no subscription change.
Worktree `tripwise-p4`; the shared checkout and the real `.data` were never reset or rewritten (offline QA used copies).

## 1. Baseline and quota

| Check | Value |
|---|---|
| Account API (free), 2026-12-04 17:22 UTC | Free Plan, **177 searches left**, this month 73, last hour 0, renewal 2027-01-03 |
| Ledger reconciliation | 73 = 64 (09:10 snapshot) + 9 ledger charges after it, 3 of them "Fully empty" → **empty successful searches are billed** |
| App daily limit (30) | reached for 2026-12-04 → no paid request before 00:00 UTC; the limit was **not** raised |
| Phase 4 floor | 157 searches left (177 − 20); `scripts/qa/live-probe.ts` refuses below it |

## 2. Credit enforcement audit (PR #36)

* **Race fixed**: two parallel origins with one credit left could both pass `canSpend()` and spend two. Now a request
  reserves its credit (`tryReserve`) before it is sent, under one in-process lock; pending reservations count toward
  the monthly, daily, hourly, category and account limits; `commit`/`release` settle after the response.
  Six new tests in `client.test.ts` / `routing.test.ts` fail on the old client.
* Outcome rules: success and empty result → charged; timeout → counted as charged (SerpApi may have processed it);
  network failure, HTTP error and processed error → free.
* **"7 vs 6" Eurotrip discrepancy**: the 7 credits were two Eurotrip searches (3 + 4); no single search exceeded its
  6-credit cap (largest = 6). Not an enforcement bug; documented.

## 3. Search telemetry (PR #36)

`.data/search-telemetry.json` (bounded: 1 000 events + monthly totals per kind). Search, Eurotrip, discovery and
watch actions record served-from (catalogue / provider / cache / fallback / none), credits, cache hits, provider
requests, result counts by completeness, duration and **constraint categories only** — no wish text, no identity.
`TELEMETRY_ENABLED=false` switches it off; `GET /api/telemetry` returns the summary.

## 4. Remaining Phase 2 defects (PR #37)

| Defect | Fix |
|---|---|
| Weekday / time wishes ("v pátek po 15:00", "zpět nejpozději v neděli večer", "bez nočního příletu", "po práci") listed as unsupported | Parsed into `ScheduleConstraints`; strict ones filter, soft ones ("po práci") only rank; unknown flight times are never "met" and the card says so (card rendering: PR #39) |
| Latest return date ignored | `latestReturn` bounds the departure window (`dateTo ≤ latestReturn − minNights`); arrival date is the deadline |
| "na 14 dní" / "za dva týdny" / "během následujících dvou týdnů" | 13–14 nights; departure around today + 14 (± 2); departure window tomorrow … today + 14 |
| SUF, TPS, BFS (and GLA) without metadata | Profiles + search modes; test: every destination in the real catalogue fixture has coordinates, categories and modes |
| `originalPrice` a 2-adult total next to per-person `priceCzk` | `ProviderPrice.passengers` records what the provider amount covers; legacy records are never split or rewritten |

NL benchmark: 53/53, 173/173 fields, 0 flagged (7 previously flagged as unsupported).

## 5. Real-world recommendation review (PR #38, #39)

Everyday wishes on the real catalogue (production build, dummy key, 0 credits):

| Wish | Defect | Fix |
|---|---|---|
| "Levně kamkoliv na prodloužený víkend v lednu" | "Doporučujeme, protože … má očekávanou teplotu 3 °C" | temperature is a reason only from 18 °C |
| "Víkend u moře z Prahy" (January) | 10 °C sold as a beach plus | "Mimo koupací sezónu (kolem 13 °C) — spíš na procházky u moře než ke koupání." |
| "Řím na 3 noci", live search blocked | 0 results although the catalogue has Rome for 2 and 4 nights | ±1 night from the stored catalogue as labelled relaxed results, fare variants once |
| "Někam na 4 noci s batohem do 3000 Kč" | Rome twice in the top 5 (a day apart) | one trip per city first (`destinationsFirst`) |
| Weekday/time wish | notes computed but never shown | `cardNotesById` → `DestinationCard` notes |
| Cost clauses | "Kč.." / "Kč., " | one sentence |

## 6. Catalogue-first evaluation

53 benchmark wishes on the production build, dummy key, fallbacks off, copy of the real catalogue (194 offers):

| Served from | Wishes |
|---|---|
| catalogue only, 0 credits | **30 (57 %)** |
| needs fresh data (would pay) | 15 — long-haul 5, May–summer dates 5, BTS/OSR-only 2, exact dates 3 |
| thin catalogue (1–3 matches) → fallback | 8 — specific cities (Rome, Barcelona, Paris) and narrow filters |

The gaps are structural: no long-haul offers, a horizon concentrated on Dec–Feb (95 of 194 offers in January),
and few offers from regional airports.

## 7. Price-observation coverage

Measured with the app's own reference rules (`scripts/qa/observation-coverage.ts`, read-only):

* 194 offers, 189 reference points, 152 route × stay-length groups; **no group has the 5 comparable trips** a route
  reference needs; 190/194 offers have no reference at all, 4 a region-level one; 171 offers carry one observation.
* Explore gives breadth (one date per destination), never depth. A route reference needs 5+ dated trips on one
  route and stay length: one **Calendar** request returns up to 31 departure days for one route and stay length →
  route-period evidence for 1 credit (query with `stops=1` on direct routes so the product key matches the
  Ryanair/direct offers it is compared with). Ryanair's fare finder (`oneWayFares`) gives the same depth for free on
  Ryanair routes.

Strategy (monthly, after the interactive allocation and the reserve):

| Budget | Breadth (Explore) | Depth (Calendar, route × stay) | Long-haul | Verification |
|---|---|---|---|---|
| **250** (free plan, ~120 for discovery) | PRG + VIE weekly, Europe, 2 stay lengths: ~16 | top 40 routes by demand, 1 month ahead: 40 | 10 seeds (1 per destination/month) | — (labels only on route-period evidence) |
| **1 000** | 4 origins weekly: ~35 | top 150 routes × 2 months: 300 | 40 seeds | Flights re-check of every "exceptional" label before it is shown: ~40 |
| **5 000** | 7 origins twice weekly, 3 stay lengths: ~180 | 400 routes × 3 months, refreshed twice a month: 2 400 | 150 seeds | ~200 |

Thresholds are **not** lowered to create labels: with route-period evidence on the top routes, labels appear where
the data supports them.

## 8. Beta API economics

Assumptions (to be replaced by telemetry once there are real users):

* SerpApi public plans: Free 250; Developer $75 / 5 000; Production $150 / 15 000; Big Data $275 / 30 000;
  Enterprise from $3 750 / 100 000 (listings, verify at checkout). 1 USD = 22 CZK.
* Per active user and month: searches × share needing fresh data × credits per paid search + Eurotrips × credits.
  Low 8 × 30 % × 1.2 + 0.25 × 4 = **3.9**; mid 12 × 43 % (measured, § 6) × 1.5 + 0.5 × 4 = **9.7**;
  high 20 × 55 % × 2 + 1 × 5 = **27**. Watches cost 0 (catalogue-only). Plus a shared discovery budget
  (250 / 1 000 / 1 000 / 2 000 / 5 000).
* Revenue: CZK 79 / month or CZK 590 / year, minus 21 % VAT and ~3 % payment fees, 60/40 monthly/yearly →
  ≈ CZK 54 net per user and month.

| Users | Credits / month (mid) | Plan | Cost | Net revenue | API share |
|---|---|---|---|---|---|
| 20 | 445 | Developer | ≈ 1 650 Kč | ≈ 1 075 Kč | 153 % |
| 100 | 1 974 | Developer | ≈ 1 650 Kč | ≈ 5 380 Kč | 31 % |
| 500 | 5 870 | Production | ≈ 3 300 Kč | ≈ 26 880 Kč | 12 % |
| 1 000 | 11 740 | Production | ≈ 3 300 Kč | ≈ 53 760 Kč | 6 % |
| 5 000 | 53 700 | Enterprise | ≈ 82 500 Kč | ≈ 268 800 Kč | 31 % (low 2 %, high 61 %) |

Reading: below ~60 paying users the plan costs more than it earns; 100–1 000 users are comfortable; at 5 000 the
Big Data → Enterprise cliff (30 k → 100 k searches) dominates — the catalogue-only share, cross-user cache hits and a
per-user monthly credit cap decide whether it stays near 10 % or reaches 60 %.

## 9. Live validation (2026-12-05, 03:58–04:05 UTC)

Runner: `scripts/qa/live-probe.ts` — one pre-registered experiment per run through the app's `SerpApiClient`
(real ledger, hard reservation, all global limits, a per-experiment `CreditBudget`), Account API check before and
after, refusal below the floor (157). Fixtures keep the response body only (no metadata URLs or parameters).

**Spent: 17 of 20 credits** — ledger 17, Account API 177 → 160 (exact match; the Account API lags by a request or
two between calls). 3 credits unused.

| # | Experiment | Credits | Result | Decision |
|---|---|---|---|---|
| 1 | Explore PRG → Asia (`/m/0j0k`), `hl=cs` | 1 | 99 destinations, 22 priced (TLV 5 260, AUH 6 003, DXB 8 395, BKK 12 446 Kč …) | run the control |
| 2 | same, `hl=en` (app default) | 1 | 99 destinations, **50 priced** | **H1 rejected**: language is not the cause; the 2026-12-04 empties were transient provider answers. Keep `hl=en` (more prices) |
| 3 | discovery scan, profile `asia` (cap 2) | 1 | PRG from the Tripwise cache (the response of #2 had replaced the empty entry under the same key), VIE paid: **+56 real long-haul offers** (catalogue 194 → 250) | long-haul discovery is a rotation problem, not a dead end; "Za hranice Evropy" now shows real offers |
| 4 | Calendar PRG–CMB, 14 nights, Feb | 1 | "Fully empty" | Calendar is not a long-haul seed engine (n = 1) |
| 5 | Flights PRG–BKK 10.–24. 2. | 1 | 12 complete itineraries from 17 527 Kč (via DOH); `price_insights` typical 15 000–19 000 Kč | **H2 confirmed**: exact-date Flights works for long-haul seeds and returns a free price reference |
| 6 | Flights one-way PRG → BCN | 1 | 8 flights from 998 Kč | one-way capability established |
| 7 | Flights one-way STN → PRG (single airport, same date as the 12-04 empty call) | 1 | 7 flights from 615 Kč | the five-airport list (or that moment) was the problem |
| 8 | Flights one-way BCN → `PRG,VIE` | 1 | 5 flights to each airport | open-jaw: home + one alternative per request (PR #40) |
| 9 | Explore one-way BGY → Europe | 1 | 25 offers from 415 Kč | **H7 rejected**: BGY round-trip emptiness does not affect Eurotrip onward legs |
| 10 | Eurotrip PRG+VIE, next 3 months, 7–14 nights, 2–4 stops, min 2 nights/stop, prefer direct | 6 | 2 complete itineraries (PRG→Řím→Manchester→PRG 1 717 Kč; PRG→Řím→Manchester→Barcelona→Neapol→PRG 3 405 Kč), 13 partial routes, cap reached | planner validated live: ≈ 3 credits per complete itinerary |
| 11 | Calendar PRG–BCN, 3 nights, nonstop, Feb | 1 | **26 priced days** from 1 657 Kč | **H9 confirmed**: one Calendar credit = route-period evidence on European direct routes |
| 12 | Flights PRG–NAP 29.–31. 1. vs catalogue Explore price (1 599 Kč, 32 h old) | 1 | cheapest 1 747 Kč (+9 %) | Explore "orientační cena" holds within ±10 % after ~1.5 days |

Full per-request log with hypotheses and decision rules: [`credit-log.md`](credit-log.md) (the scan and Eurotrip entries say
"cache: bypassed" — not accurate for those two rows: they ran the app's normal path with the Tripwise cache, the scan
hit it for PRG, Eurotrip had 0 hits; the runner now records this per experiment).

### What changed because of the evidence
* Open-jaw: two arrival airports per request (PR #40); the flag stays off by default, ready to enable.
* No `hl` change (H1 rejected). Step deferral (3 consecutive paid empty runs, re-try every 72 h) already tolerates
  transient empties; no change.
* Observation strategy (§ 7): Calendar is the depth engine for European routes only; long-haul depth comes from
  exact-date Flights seeds, whose `price_insights.typical_price_range` is a free reference (follow-up).

## 10. Browser QA (production build, dummy key, data copy, 0 credits)

Desktop and mobile (375 × 812): search with weekday/time wish (notes on cards), "Řím na 3 noci" (relaxed
alternatives with reasons), Eurotrip and Hlídač pages, trip detail open-jaw section (radio, blocked request →
429 with a clear message), homepage "Za hranice Evropy" with the new long-haul offers (no photos yet: the scan
ran without photo lookups). Ledger hash of the QA copy unchanged throughout.

## 11. Open points
* Long-haul offers have no photos until the next scan with photo lookups.
* `price_insights` (typical range per Flights query) is not used as price evidence yet.
* Empty-state budget button "Počítat 7 000 Kč za celý výlet" appears for wishes without a stated budget.
* Explanation grammar "protože vejde se do rozpočtu" (word order).
