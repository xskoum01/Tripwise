# Search intelligence — duration policy & Calendar date optimiser

## What changed

**Separated concepts** (previously one `minNights/maxNights` pair):

| Concept | Where | Notes |
|---|---|---|
| User requirement | `parseTravelWish` → `durationSource: "explicit"` | Wish numbers, advanced filters, discovery profiles. Always wins, never widened. |
| Inferred preference | `durationPolicy.ts` → `durationPolicy.ideal` | From the trip intent (beach, city break …), never from destination traits. |
| Provider query parameter | `exploreDurationForRequest()` | Explore's weekend/week/two-weeks bucket. Never written back into the request. |
| Final eligibility | `minNights/maxNights` = `durationPolicy.acceptable` | Hard filter; results are filtered by it after the provider call. |

**Czech semantics** (`tripLength.ts`): N nocí = N nights, N dní = N − 1 nights, word numerals
("dvě noci"), "týden" ≈ 6–8 nights, "dva týdny" ≈ 13–15, "víkend" = weekend (2–3, beach 3–4, never > 4),
"prodloužený víkend" = 3–4. Date phrases ("první týden v červnu", "příští týden") are not lengths.
Weekend eligibility now uses the real dates (stay includes a Friday or Saturday night).

**Duration policy** (defaults, `DURATION_POLICY_<INTENT>="min-max"` overrides the ideal range):

| Intent | Ideal | Acceptable (hard filter) | Recommended from |
|---|---|---|---|
| Anywhere | 2–7 | 1–10 | 2 |
| City break | 2–3 | 1–5 | 2 |
| Sightseeing | 3–5 | 2–7 | 3 |
| Beach | 5–8 | 4–10 | 4 |
| Island | 7–10 | 5–14 | 6 |
| Beach weekend | 3–4 | 2–4 | 3 |
| Long-haul (region scope or far destination) | 10–21 | 7–28 | 7 |
| Weekend | 2–3 | 1–4 | 2 |
| Explicit | user-defined | user-defined | user min |

Last minute (wish or window ≤ 21 days) keeps the intent's lengths and orders optimiser routes by proximity.

**Duration suitability** (0–1, isolated): 1 inside the ideal range, −0.2 per night outside, 0 outside
the acceptable range; known short usable time at the destination costs at most 0.15, unknown times
cost nothing. Used only for: optimiser priority, recommendation eligibility (`featured.bestValue`),
a bounded −8…0 ranking adjustment among relevant results (not for "nejlevnější"), and the
representative date of a catalogue card (cheapest unless outside the ideal length and an ideal-length
date costs ≤ 10 % / 300 Kč more; "Nejlevnější" sort stays price-first). Global scoring weights are unchanged.

**Never losing real offers**: offers that only miss the requested length are returned as
`catalogueOnlyResults` (not shown as matches) and still enter the catalogue. Relaxed / off-topic
results stay in their own sections.

**Fallback**: decided on results that fit the requested length (`relevantCount`), not the raw count.

## Google Flights Calendar date optimiser (on for interactive search, off for discovery)

`engine=google_flights_calendar` (`date_range_start/end`, `round_trip_days`) → `prices[]`
(`outbound_date`, `return_date`, `price`, `low_price`). Normalised as indicative **price-only**
offers (`provider: "serpapi-calendar"`); nothing else is invented.

* **Specific destination, flexible dates** (`calendarRouteDateFinder`): one Calendar request for the
  exact policy length replaces the Explore date lookup (works beyond Explore's 6-month horizon); the
  cheapest date goes to Google Flights, other good dates are added as price-only offers. Calendar
  failure → the old Explore lookup.
* **Flexible search** (`planDateOptimization` → `runDateOptimizer`): only when fewer than
  `DATE_OPTIMIZER_MIN_SUITABLE_RESULTS` well-suited results exist, for the cheapest routes that pass
  every non-duration constraint and have no suitable date in the results or the catalogue.
* Before every call: catalogue, response cache (`peekCache`, free), per-action `CreditBudget` (shared
  with the search / scan — no separate allowance), global remainder ≥ `DATE_OPTIMIZER_MIN_REMAINING_CREDITS`.
* Additive only; timeouts, quota and empty calendars degrade to "no extra dates".

| Env | Default |
|---|---|
| `DATE_OPTIMIZER_ENABLED` | `true` (only the value `false` turns it off) |
| `DATE_OPTIMIZER_MAX_ROUTES` | 2 |
| `DATE_OPTIMIZER_MAX_CALENDAR_REQUESTS` | 2 |
| `DATE_OPTIMIZER_CACHE_TTL_MINUTES` | 360 |
| `DATE_OPTIMIZER_MIN_REMAINING_CREDITS` | 60 |
| `DATE_OPTIMIZER_MIN_SUITABLE_RESULTS` | 4 |
| `DATE_OPTIMIZER_OFFERS_PER_ROUTE` | 3 |
| `DATE_OPTIMIZER_IN_DISCOVERY` | `false` |

## Regression baseline (identical recorded responses, offline)

`src/lib/search/__tests__/searchBaseline.test.ts` replays recorded SerpApi responses
(`fixtures/recorded`) through `searchTrips` for a fixed scenario matrix; the same file ran on `main`
(fd9872d) and on this branch. Run with `BASELINE_OUT=out.json [BASELINE_OPTIMIZER=true] npx vitest run src/lib/search/__tests__/searchBaseline.test.ts`.
Cells: shown matches / matches of the expected length · unique destinations · cheapest match (Kč) ·
paid calls · request nights. Replay time is 0–11 ms per scenario on every version.

| Scenario | Before (main) | After, optimiser off | After, optimiser on |
|---|---|---|---|
| Kamkoliv levně | 12/12 · 10 dest · 828 · 2 cr · 1–5 n | 12/12 · 10 dest · 828 · 2 cr · 1–10 n | 12/12 · 10 dest · 828 · 2 cr · 1–10 n |
| Z Prahy kamkoliv | 12/12 · 12 dest · 972 · 1 cr · 1–5 n | 12/12 · 12 dest · 972 · 1 cr · 1–10 n | 12/12 · 12 dest · 972 · 1 cr · 1–10 n |
| Z Pardubic kamkoliv | 0/0 · 0 dest · – · 1 cr · 1–5 n | 0/0 · 0 dest · – · 1 cr · 1–10 n | 0/0 · 0 dest · – · 1 cr · 1–10 n |
| K moři v lednu | 6/0 · 5 dest · 1246 · 2 cr · 1–5 n | 12/10 · 12 dest · 1435 · 2 cr · 4–10 n | 12/10 · 12 dest · 1435 · 2 cr · 4–10 n |
| K moři v červnu | 1/0 · 1 dest · 1425 · 0 cr · 1–5 n | 0/0 · 0 dest · – · 0 cr · 4–10 n | 0/0 · 0 dest · – · 0 cr · 4–10 n |
| Na týden k moři v lednu | 6/0 · 5 dest · 1246 · 2 cr · 1–5 n | 12/12 · 12 dest · 1435 · 2 cr · 6–8 n | 12/12 · 12 dest · 1435 · 2 cr · 6–8 n |
| Na víkend k moři | 11/5 · 9 dest · 1164 · 2 cr · 1–5 n | 12/6 · 9 dest · 1164 · 2 cr · 2–4 n | 12/6 · 9 dest · 1164 · 2 cr · 2–4 n |
| Víkend v Římě | 0/0 · 0 dest · – · 3 cr · 3–5 n | 2/2 · 1 dest · 1538 · 3 cr · 1–4 n | 2/2 · 1 dest · 1538 · 3 cr · 1–4 n |
| Na dvě noci do Barcelony v únoru | 0/0 · 0 dest · – · 1 cr · 3–5 n | 0/0 · 0 dest · – · 1 cr · 2–2 n | 3/3 · 1 dest · 1503 · 2 cr · 2–2 n |
| K moři na 3 noci | 12/4 · 9 dest · 1164 · 2 cr · 1–4 n | 5/5 · 5 dest · 1339 · 2 cr · 3–3 n | 5/5 · 5 dest · 1339 · 2 cr · 3–3 n |
| Z Vídně do Dubrovniku v červnu na týden | 0/0 · 0 dest · – · 0 cr · 3–5 n | 0/0 · 0 dest · – · 0 cr · 6–8 n | 3/3 · 1 dest · 1484 · 2 cr · 6–8 n |
| City break v únoru | 11/10 · 9 dest · 972 · 2 cr · 1–5 n | 11/10 · 9 dest · 972 · 2 cr · 1–5 n | 11/10 · 9 dest · 972 · 2 cr · 1–5 n |
| Z Vídně kamkoliv na 5 nocí v lednu | 12/0 · 12 dest · 828 · 1 cr · 1–5 n | 0/0 · 0 dest · – · 1 cr · 5–5 n | 3/3 · 1 dest · 2093 · 3 cr · 5–5 n |
| Objevování cheap-europe:PRG | 30/30 · 30 dest · 1031 · 1 cr · 5–10 n | 30/30 · 30 dest · 1031 · 1 cr · 5–10 n | 30/30 · 30 dest · 1031 · 1 cr · 5–10 n |
| Objevování cheap-europe:VIE | 0/0 · 0 dest · – · 1 cr · 5–10 n | 0/0 · 0 dest · – · 1 cr · 5–10 n | 0/0 · 0 dest · – · 1 cr · 5–10 n |
| Objevování weekend:PRG | 30/30 · 30 dest · 972 · 1 cr · 1–4 n | 30/30 · 30 dest · 972 · 1 cr · 1–4 n | 30/30 · 30 dest · 972 · 1 cr · 1–4 n |
| Objevování weekend:VIE | 30/30 · 30 dest · 828 · 1 cr · 1–4 n | 30/30 · 30 dest · 828 · 1 cr · 1–4 n | 30/30 · 30 dest · 828 · 1 cr · 1–4 n |
| Objevování beach:PRG | 14/20 · 14 dest · 1031 · 1 cr · 5–10 n | 14/20 · 14 dest · 1031 · 1 cr · 5–10 n | 14/20 · 14 dest · 1031 · 1 cr · 5–10 n |
| Objevování summer:PRG | 0/0 · 0 dest · – · 0 cr · 5–10 n | 0/0 · 0 dest · – · 0 cr · 5–10 n | 0/0 · 0 dest · – · 0 cr · 5–10 n |
| Objevování regional:PED | 0/0 · 0 dest · – · 1 cr · 5–10 n | 0/0 · 0 dest · – · 1 cr · 5–10 n | 0/0 · 0 dest · – · 1 cr · 5–10 n |

| Scenario | Valid real offers (before / after / after+opt) | Unique destinations of all real offers |
|---|---|---|
| Kamkoliv levně | 60 / 60 / 60 | 39 / 39 / 39 |
| Z Prahy kamkoliv | 30 / 30 / 30 | 30 / 30 / 30 |
| Z Pardubic kamkoliv | 0 / 0 / 0 | 0 / 0 / 0 |
| K moři v lednu | 12 / 20 / 20 | 10 / 20 / 20 |
| K moři v červnu | 2 / 1 / 1 | 2 / 1 / 1 |
| Na týden k moři v lednu | 12 / 20 / 20 | 10 / 20 / 20 |
| Na víkend k moři | 17 / 21 / 21 | 14 / 14 / 14 |
| Víkend v Římě | 0 / 3 / 3 | 0 / 1 / 1 |
| Na dvě noci do Barcelony v únoru | 0 / 0 / 4 | 0 / 0 / 1 |
| K moři na 3 noci | 21 / 21 / 21 | 14 / 15 / 15 |
| Z Vídně do Dubrovniku v červnu na týden | 0 / 0 / 4 | 0 / 0 / 1 |
| City break v únoru | 13 / 13 / 13 | 11 / 11 / 11 |
| Z Vídně kamkoliv na 5 nocí v lednu | 15 / 15 / 18 | 15 / 15 / 15 |
| Objevování cheap-europe:PRG | 30 / 30 / 30 | 30 / 30 / 30 |
| Objevování cheap-europe:VIE | 0 / 0 / 0 | 0 / 0 / 0 |
| Objevování weekend:PRG | 30 / 30 / 30 | 30 / 30 / 30 |
| Objevování weekend:VIE | 30 / 30 / 30 | 30 / 30 / 30 |
| Objevování beach:PRG | 20 / 20 / 20 | 20 / 20 / 20 |
| Objevování summer:PRG | 0 / 0 / 0 | 0 / 0 / 0 |
| Objevování regional:PED | 0 / 0 / 0 | 0 / 0 / 0 |

Catalogue (168 offers, 56 destinations): representative card dates identical before/after on this
snapshot (no destination had an ideal-length date within 10 %); discovery scan intake identical.

## Live Calendar benchmark (2026-12-04, 4 credits, Account API 211 → 207)

| Query | Response | Valid dates | Cheapest | Max |
|---|---|---|---|---|
| VIE→DBV, June 2027, 7 nights | 1.0 s | 30 | 8.–15. 6. · 1 484 Kč | 4 036 Kč |
| PRG→BCN, Feb 2027, 2 nights | 2.7 s | 28 | 26.–28. 2. · 1 503 Kč | 3 994 Kč |
| VIE→MLA, 10 Jan–9 Feb 2027, 5 nights | 1.2 s | 31 | 10.–15. 1. · 922 Kč | 4 929 Kč |
| VIE→KRK, 5–31 Jan 2027, 5 nights (planned by the flexible trigger) | 1.3 s | 27 | 22.–27. 1. · 2 093 Kč | 3 654 Kč |

Each Calendar request costs 1 credit. The responses are stored (without parameters/keys) as replay fixtures.

## Limitations

* Calendar covers one origin → one destination and ≤ 31 outbound days per request; prices are
  indicative (no flights, times or airline) until "Aktualizovat cenu" loads Google Flights.
* For specific searches with multiple departure airports the Calendar uses the first one.
* An empty Calendar for a route still costs 1 credit before the Explore fallback.
* Usable destination time is only known for complete Google Flights itineraries (extension point).
| VIE→NAP, Feb 2027, 6 nights (2026-12-04, 1 credit) | 0.8 s | 28 | 7.–13. 2. · 1 022 Kč | – |

The VIE→NAP query is the "impractically short stay" case: the catalogue knew only a 2-night Naples
trip (1 164 Kč); the Calendar found a 6-night stay for less. The response is recorded as
`fixtures/recorded/calendar-VIE-NAP-6.json` and replayed by `optimizer.test.ts` and
`searchIntelligence.test.ts`.

## Decision: enabled by default for interactive search (2026-12-04)

The brief's conditions, checked against the evidence above:

| Condition | Evidence |
|---|---|
| API behaves reliably | 5 of 5 live Calendar calls answered in 0.8–2.7 s with 27–31 valid dates; timeouts / empty calendars degrade to "no extra dates" (tests). |
| Meaningful alternatives | Barcelona exact 2 nights (0 → 3 matches), Dubrovnik beyond Explore's horizon (0 → 3), "Z Vídně kamkoliv na 5 nocí" (0 → 3), Naples 6 nights cheaper than the known 2-night trip. |
| Discovery coverage preserved | Discovery scans never run it (`DATE_OPTIMIZER_IN_DISCOVERY=false`, guarded in `plan.ts` and `routeDates.ts`, test "discovery scans never call the Calendar"); baseline discovery rows identical. Broad searches ("Kamkoliv levně") unchanged: same 12 results / 10 destinations, no Calendar call. |
| Credit consumption acceptable | At most +1 credit per search in the replay matrix, always inside the existing per-search cap of 3; skipped when the monthly remainder is ≤ 60; 6 h cache. No new allowance. |
| Regression tests pass | Full suite green with the default on; tests that cover the off path set `DATE_OPTIMIZER_ENABLED=false` explicitly. |

Limitations: Calendar prices are indicative (price-only, no flight times) until "Aktualizovat cenu"
resolves a concrete itinerary; only routes already found by Explore / Flights are optimised; one
origin per job.


## Parser & constraint audit (2026-12-04)

Offline NL benchmark: `src/lib/search/__tests__/benchmark/` (53 Czech queries — short, conversational,
no diacritics, typos, multi-constraint; 6 of them held out, written after the first fixes). Each stated
constraint is scored *ok* (applied), *flagged* (reported as unsupported), *ignored* (silently dropped)
or *wrong* (wrong value / invented). Run: `BENCHMARK_OUT=nl.json npx vitest run src/lib/search/__tests__/benchmark`.
The gate fails on any wrong field or on satisfaction below 100 %.

| | Before (main 102fb75, 47 cases) | After (53 cases) |
|---|---|---|
| Correct / partial / incorrect | 27 / 14 / 6 | 53 / 0 / 0 |
| Stated constraints applied or reported | 77.7 % | 100 % (7 fields reported as unsupported) |
| Silently ignored / wrong | 21 / 12 | 0 / 0 |

Fixed (`lib/search/wishConstraints.ts`):

* **Budget from non-money numbers** — "Od 10. do 20. června" set a 20 Kč budget, "max 1 přestup" 1 Kč
  (zero results). A budget is now only an amount with a money unit, or ≥ 300 not followed by a date,
  month, nights, days, degrees or connections.
* **Exact trip dates** — "od 10. do 20. června", "12.–15. března", "od 28. června do 5. července",
  "10. 6. – 20. 6." → departure + return (`datePrecision: "exact"`, explicit nights). Google Flights
  gets the exact pair instead of an Explore lookup (replay: 0 → 2 matches, 3 → 2 credits).
* **Flexible window ≠ exact trip** — advanced filters "Nejdřív / Nejpozději" (1. 6. – 30. 6.) were sent
  to Google Flights as one 29-night round trip and skipped the date finder. `exactDatesOf` now treats a
  date pair as exact only with `datePrecision: "exact"` or when its span is itself an allowed length.
* **Whole-trip and party budgets** — "celý výlet do 10 000" is a total budget; "pro dva do 20 000"
  (total) is 10 000 per person (prices stay per person; the chip "Cestující" undoes the split).
* **Travellers** — "pro dva", "pro 4 osoby", "s manželkou" → `adults` (wins over the preference).
* **Max connections** — "maximálně jeden přestup", "max 1 přestup", "bez šílených přestupů" →
  `maxStops` (SerpApi `stops`, post-filter on known segments; unknown connections never fail it).
  An explicit wish beats a "direct only" preference.
* **Synonyms** — "přímé lety", "přímým letem", "nonstop"; "brzy ráno" (soft early-departure penalty,
  now with a chip); "přes 25 stupňů"; "co nejlevněji"; "kamkoliv na světě" (`exploreScope: "world"`);
  seasons "na jaře", "v létě", "na začátku léta" (`datePrecision: "season"`).
* **Destination read as origin** — "do Vídně" no longer makes Vienna a departure airport
  (except "návrat do Vídně").
* **Chips** — a removed chip now also beats advanced-filter overrides and preference defaults (before,
  removing "jen přímé" with the preference on brought it straight back); removing a chip switches the
  filter off in the panel, re-applying the filter brings the constraint back. New chips: max.
  connections, "ne brzy ráno", travellers.
* **Never silently ignored** — weekdays ("odlet v pátek, návrat v neděli"), "po práci" and "nejpozději
  zpět v neděli večer" are listed under "Tohle zatím neumíme zohlednit".

Replay baseline (`searchBaseline.test.ts`, identical recorded responses): all 20 previous scenarios
unchanged with the optimiser on and off; new scenarios "Do Říma od 4. do 8. února" and "Řím 4.–8. února,
max 1 přestup" 0 → 2 matches and 3 → 2 credits; "… jen přímé lety" drops the connecting offer.

Known parser limits: "Za 14 dní" is read as a 13-night stay (could also mean "in two weeks");
"Nejpozději" in the advanced filters bounds the departure, not the return.

## Phase 3 — price evidence and trip alternatives (2026-12-04)

Code: `src/lib/intelligence/` (`priceStats.ts`, `priceEvidence.ts`, `tripAlternatives.ts`). Pure functions over
stored catalogue offers, computed on read (`getCatalogueSnapshot`, `getOfferById`). No provider call, nothing stored.

### Observation provenance (defect fixed)

A SerpApi answer re-served from the 6 h cache used to refresh `lastCheckedAt` and `expiresAt`. In the real catalogue
(2026-12-04), 91 of 94 SerpApi offers showed a check time a median of 249 min after the provider's `processed_at`.
The observation time is now the earliest of the catalogue echo time (`checkedAt`) and `processed_at` (`sourceDataAt`),
never later than now (`offerFactory.observedAt`). New observations record `provider` and `completeness`. Older points
stay as they are and are not used for like-for-like itinerary history.

### Three histories, never mixed

| Concept | Source | Used for |
|---|---|---|
| Exact itinerary | `offer.priceHistory`, same provider only, consecutive repeats collapsed | "Nejnižší cena tohoto letu" (≥ 3 checks on ≥ 2 days, current ≥ 3 % under the previous low) |
| Route reference | one point per distinct trip (route + dates + product), cheapest current price, ≤ 45 days old | route / region labels |
| Flexible opportunity | per-watch `ruleObservations` (Watchlist, unchanged) | watch events |

An Explore price later upgraded to a Google Flights itinerary is not a price drop. Neither is a different date.

### Reference groups and thresholds

Comparable trips share the stay bucket (1–3 / 4–6 / 7–13 / 14+ nights) and the product (direct vs connecting × checked
bag or not). Prices are always per person in CZK (the catalogue invariant), so passenger counts and currencies cannot mix.

1. **route-period**: same route, departure within ±31 days, at least 5 other trips. Allowed labels: "Mimořádná
   příležitost" (≥ 8 trips, below all of them and ≤ 0.65 × median), "Nejnižší zaznamenaná cena" (below all of them and
   ≤ 0.9 × median), "Pod obvyklou cenou" (≤ 0.85 × median and ≤ p25).
2. **route** (any period, at least 5 other trips): only "Nejnižší zaznamenaná cena", because seasons are mixed.
3. **region** (same destination from our airports, at least 8 trips from at least 3 airports, low confidence): only
   "Výhodná cena" (≤ 0.75 × median and ≤ p25).
4. Otherwise no label: the price is shown on its own.

Why these minimums: the median of 5 is the smallest sample where one junk fare (Explore returned 105 767 Kč fares) cannot
move it. In the real catalogue, no route has more than 2 other comparable trips for one stay bucket and product. The
honest result today is therefore **0 labels**. Labels are shown only for fresh or aging offers (< 36 h). Every label states
its basis ("N jiných termínů na trase X → Y … medián Z Kč"). A percentage is never shown.

### Trip alternatives ("Stojí za zvážení" on the trip detail)

Alternatives are taken only from offers already loaded for the same destination. Each line compares two real offers,
there is at most one per kind, and at most 3 are shown:

| Kind | Rule |
|---|---|
| Cheaper date | departure ±3 days, nights ±1, saves ≥ max(300 Kč, 10 %) |
| Longer stay | +1 to +3 nights for at most max(150 Kč, 5 %) more |
| Better times | known times only, ≥ 8 more usable hours for at most max(400 Kč, 20 %) more |
| Direct flight | the selected offer has a connection; a direct one costs at most max(300 Kč, 10 %) more |
| Other airport | only the user's airports (Nastavení); fare ≥ max(300 Kč, 10 %) cheaper **and** ≥ 300 Kč cheaper after the estimated ground cost (`AIRPORT_COST_PROFILES`), with the travel time stated |

A different arrival airport of the same city is always named. The selected trip stays selected.

### Benchmark (offline)

`src/lib/intelligence/__tests__/benchmark/` holds 18 price cases and 12 alternative cases, 8 of them held out. Phase 3
gets all of them right (held-out included) and makes no false price claims. The original behaviour got 44 % of the price
cases right (it had no relative judgement, and its `priceChangeSinceFirstSeen` would read 3 cases as false price drops)
and 50 % of the alternative cases (it never suggested one). On the real catalogue: 0 labels and 13 of 194 offers with at
least one alternative (airports PRG + VIE).
