# Search & Discovery intelligence audit — 2026-12-04

Baseline: `main` 102fb75. Zero paid SerpApi requests: every number below comes from recorded
responses (`src/lib/search/__tests__/fixtures/recorded`) or from the real catalogue captured on
2026-12-04 (`src/lib/discovery/__tests__/fixtures/catalogue-2026-12-04.json`, 194 offers, price
history trimmed, no keys). Before/after always on identical data.

## Benchmarks (offline, repeatable)

| Benchmark | Command | Gate |
|---|---|---|
| NL parser (53 Czech queries) | `BENCHMARK_OUT=nl.json npx vitest run src/lib/search/__tests__/benchmark` | no wrong field, 100 % of stated constraints applied or reported |
| Catalogue intelligence | `BENCHMARK_OUT=cat.json npx vitest run src/lib/discovery/__tests__/benchmark` | 194 active, ≥ 58 destinations, 7 airports, valid data, rubric 100 %, no duplicates on re-ingest |
| Search replay | `BASELINE_OUT=out.json [BASELINE_OPTIMIZER=true] npx vitest run src/lib/search/__tests__/searchBaseline.test.ts` | metrics; compared before/after |

Recommendation rubric (documented in `catalogueMetrics.ts`, rule-based, no invented scores): a
destination card's headline trip is sensible to book when it has ≥ 2 nights (R1), no overnight
layover when a trip without one costs ≤ 15 % / 500 Kč more (R3), known usable time ≥ 24 h × nights
− 14 h (R4; unknown times pass) and a long-haul stay of practical length (R5). Regional headlines
(< 450 km) are reported, never failed — there is no universal minimum distance.

### Results

| Metric | Before | After |
|---|---|---|
| NL: correct / partial / incorrect | 27 / 14 / 6 (47 cases) | 53 / 0 / 0 (53 cases) |
| NL: stated constraints applied or reported | 77.7 % | 100 % (7 fields reported as unsupported) |
| NL: silently ignored / wrong fields | 21 / 12 | 0 / 0 |
| Replay "Do Říma od 4. do 8. února" | 0 matches, 3 credits | 2 matches, 2 credits |
| Replay "Řím 4.–8. února, max 1 přestup" | 0 matches, 3 credits | 2 matches, 2 credits |
| Replay, 20 existing scenarios (optimiser on/off) | — | identical |
| Catalogue: valid itinerary rate | 100 % | 100 % |
| Catalogue: headline rubric | 94.8 % (55/58) | 100 % (58/58) |
| Catalogue: duplicates when re-ingesting the same observations | 2 | 0 |
| Catalogue: destinations / countries / airports / alternatives | 58 / 22 / 7 / 43 with more dates | unchanged |
| Paid requests during the audit | — | 0 |

## Defect report

Severity: H = wrong result, M = misleading / ignored constraint, L = minor.

| # | Example (offer / query) | Observed | Expected | Sev. | Root cause | Fix | Regression risk |
|---|---|---|---|---|---|---|---|
| 1 | "Od 10. do 20. června" | budget 20 Kč → zero results | dates 10.–20. 6., no budget | H | budget regex took any number after "do" | `parseBudget`: money unit, or ≥ 300 and no date/unit after it | low — 20 old replay scenarios identical |
| 2 | "Do Lisabonu max 1 přestup" | budget 1 Kč | max 1 connection | H | same | same + `maxStops` | low |
| 3 | "12.–15. března", "od 28. června do 5. července" | whole month, 1–10 nights | exact departure + return | H | no exact-date parsing | `parseExactDates` → `datePrecision: "exact"` | low |
| 4 | Advanced filters Nejdřív 1. 6. / Nejpozději 30. 6., specific destination | one 29-night Google Flights call, filtered to nothing; date finder skipped | flexible window → Calendar date finder | H | `exactDatesOf` treated every date pair without precision as an exact trip | exact only for `"exact"` or a span that is itself an allowed length | low |
| 5 | "Celý výlet do 10000 Kč" | flight budget | whole-trip budget | M | total signals required "celkem" | `budgetKind` | low |
| 6 | "Dovolená pro dva do 20000 Kč" | 20 000 per person, 1 traveller | 2 travellers, 10 000 per person total | M | no party parsing | `parseAdults`, party split, chip undoes it | medium — new inference, labelled in assumptions |
| 7 | "Pouze přímé lety", "Nechci odlétat brzy ráno", "přes 25 stupňů", "co nejlevněji", "kamkoliv na světě", "na jaře" | ignored | applied | M | missing synonyms | `wishConstraints.ts` | low |
| 8 | "Odlet v pátek a návrat v neděli", "po práci", "nejpozději zpět v neděli večer" | silently ignored | applied or reported | M | not supported | reported under "Tohle zatím neumíme zohlednit" | none |
| 9 | "s manželkou na víkend do Vídně" | Vienna as departure airport | destination, not origin | M | origin names matched anywhere | ignore "do <město>" unless "návrat do" | low |
| 10 | Remove chip "jen přímé" with the preference on (or any advanced-filter chip) | chip came straight back | constraint removed | M | overrides applied after `cleared` | cleared fields beat overrides; chip removal resets the filter; re-applying restores it | low |
| 11 | vie-pfo-2026-12-12-2026-12-16 (Pafos, 4 n., arrival 23:40, return 06:55) headlined; ktw-stn-2027-01-30 (London, 32 h on site); bts-tps-2027-01-28 | card led with a trip that has ~1 day less than its nights | a daytime date ≤ 10 % / 300 Kč dearer | M | representative date ignored known usable time | `pickRepresentative` uses usable hours (bounded, unknown = neutral) → Pafos 1 168 Kč (13:00 / 20:00), London 974 Kč 4 n., Trapani 881 Kč 7 n.; cheaper dates stay under "další termíny" | low |
| 12 | prg-alc-2027-01-08…-eurowings-and-vueling + …-eurowings-vueling; same for prg-svq-2027-04-01 | one trip stored twice; price-only Explore copy never upgraded | one offer, upgraded to the complete itinerary | L | airline spelled "X and Y" (Explore) vs "X + Y" (Flights) → two ids | merge reuses the stored id for the same route, dates and airline set (ids stay stable) | low |
| 13 | prg-fco-2027-02-04 (5 offers) | `originalPrice` is the 2-adult total, `priceCzk` per person | consistent per-person data | L | `originalPrice` = provider total | not changed (not shown in the consumer UI); backlog | — |
| 14 | SUF Lamezia, TPS Trapani, BFS Belfast | no categories / coordinates | "K moři" for Lamezia/Trapani | L | missing destination metadata | backlog (unknown destinations stay eligible and are shown) | — |

Checked and correct: EUR→CZK conversion (rate 24.98–25.02 on all 101 EUR offers), nights vs dates,
segment order, departure dates vs segments, cost-estimate flight price, variant policy (Sevilla:
direct Ryanair 3 990 Kč recommended over a 3 629 Kč connection with an overnight layover in Barcelona),
route relevance (PRG↔VIE hidden), expiry, stale display metadata refreshed at read time
(`withCurrentDisplay`).

## Recommendation audit

* Destination appeal (curated metadata) dominates `interestScore` (50 / 30 / 0); 51 of 58 shown
  destinations are highlight-worthy. Non-highlighted: regional (< 450 km) or appeal 1 (Košice,
  Varšava, Brusel, Banja Luka) — they stay in the grid, only not featured. No change without evidence
  of a better ordering.
* Card headline: cheapest suited date (now incl. usable time); "Nejlevnější" sort stays price-first.
* Long-haul: 0 % of the catalogue (Explore region areas returned empty live, documented in
  PROJECT_STATE) — a provider limitation, not suppression by European prices (`longHaulHighlights`
  uses its own section and soft regional budgets).
* Regional airports: BTS 13, KTW 16, BRQ 7, PED 3, OSR 3 offers visible; Ostrava→Málaga is "Tip týdne".

## Provider strategy & credits

* Exact dates now go straight to Google Flights (no Explore date lookup): −1 credit per such search.
* A flexible advanced-filter window with a specific destination uses the Calendar date finder instead
  of an exact Flights call that could never match the requested length.
* `maxStops` is sent as SerpApi `stops` (Explore, Flights, Calendar) and enforced after the call on
  known segments; Explore price-only offers with unknown connections are kept.
* Travellers from the wish change the SerpApi `adults` parameter (prices stay per person); such
  searches do not reuse cache entries made for one traveller.
* No live request was made; quota on 2026-12-04 was nearly exhausted.

## Backlog (evidence-based, prioritised)

1. Weekday and time-of-day constraints (pátek–neděle, "po práci", return deadline) — now reported as
   unsupported; implementable as post-filters on known segment times.
2. "Nejpozději" in the advanced filters bounds the departure, not the return.
3. Long-haul discovery fallback (named hubs via Google Flights) — see PROJECT_STATE next step 1.
4. Destination metadata for SUF, TPS, BFS (categories, coordinates).
5. Store `originalPrice` per person (or label the party size).
6. "Za 14 dní" is read as a 13-night stay; ambiguous with "in two weeks".
