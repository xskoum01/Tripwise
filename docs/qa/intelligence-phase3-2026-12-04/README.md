# Intelligence Phase 3 — opportunity, price and discovery intelligence (2026-12-04)

**Paid provider requests: 0.** All numbers come from the real catalogue captured on 2026-12-04
(`src/lib/discovery/__tests__/fixtures/catalogue-2026-12-04.json`), the SerpApi usage ledger, recorded responses, or
deterministic fixtures. The real `.data` was not modified: QA used a scratch copy, a dummy key and a daily limit of 1.

Labels used in this document: **implemented** (code and tests), **validated offline** (benchmark or browser on
fixtures / real snapshot), **live-verified** (nothing in this phase).

## Baseline (main b4d912c)

| Fact | Value | Source |
|---|---|---|
| Catalogue | 194 offers, 106 routes, 62 destinations, 7 airports | fixture |
| Price observations per offer | 171 × 1, 19 × 2, 4 × 3 (max 4 in `.data`) | fixture |
| Offers per route | 58 routes × 1, 27 × 2, 11 × 3, 10 with 4–6 | fixture |
| Comparable dates per route × stay bucket × product | at most 2 others | fixture |
| Consumer price labels | none ("Nejlevnější letenka" tag only) | code |
| Freshness of SerpApi offers | 91 of 94 show `lastCheckedAt` a median of 249 min after the provider's `processed_at` | `.data` |
| Providers | Ryanair unofficial 101, Explore 77, Flights 16 | fixture |
| SerpApi account (last recorded) | Free plan 250 / month, 186 left on 2026-12-04 09:10 | ledger |
| December usage | 62 credits: interactive 43, testing 15, discovery 4 | ledger |

Phase 2 status: the parser and catalogue audit (PRs #30–#32) is complete. Its open items are still in its backlog:
weekday and time filters, "Nejpozději" bounding the return, long-haul fallback, metadata for SUF / TPS / BFS,
per-person `originalPrice`, "Za 14 dní". Eurotrip flexible search is on an unmerged branch
(`feature/eurotrip-flexibility`, another session), so this phase did not touch Eurotrip code.

## Defects found and fixed

| # | Defect | Evidence | Fix |
|---|---|---|---|
| 1 | Cache hit treated as a new price check: freshness and expiry were extended | 91 / 94 SerpApi offers, median lag 249 min | `observedAt` = min(echo time, `processed_at`, now) |
| 2 | Observations had no provenance; an Explore → Flights upgrade looked like a price change of the same flight | `priceChangeSinceFirstSeen` on benchmark P8 | `provider` + `completeness` on each new observation; itinerary history same-provider only |
| 3 | A discovery step returning ~nothing was paid on every scan | live: BRQ priced 1 / 64 destinations | yield ledger + deferral after 3 low-yield paid runs, 72 h exploration floor |
| 4 | Airport name in the wrong case in the new alternatives line ("z Pardubice") | browser QA | `originGenitive` |

## Benchmarks (offline, identical data)

| Benchmark | Original | Phase 3 |
|---|---|---|
| Price cases (18, 5 held out): correct | 44 % | **100 %** (held out 100 %) |
| False price claims | – (no labels) | **0** |
| False "price drop" reads (P4, P8, H5) | 3 | 0 |
| Alternative cases (12, 3 held out): correct | 50 % (never suggested any) | **100 %** |
| Real catalogue: offers with a price label | 0 | 0 (evidence insufficient: honest) |
| Real catalogue: offers with ≥ 1 alternative (PRG + VIE) | 0 | 13 / 194 (17 with all 7 airports) |
| Discovery, simulated 8 scans: credits | 120 | 115 |
| Discovery, simulated: credits on 1-offer step | 8 | 3 (still checked every 72 h) |
| Discovery, simulated: unique offers | 258 | 258 |
| NL / catalogue / replay benchmarks (Phase 2) | pass | pass, unchanged |

## Real examples (real catalogue offers, no fabricated availability)

| Selected | Alternative now shown | Why it is better |
|---|---|---|
| Vídeň → Catania 13.–18. 1., 1 350 Kč | 13.–20. 1., 1 100 Kč | 2 nights longer and 250 Kč cheaper |
| Praha → Řím (CIA) 5.–9. 2., 1 338 Kč (late arrival) | 4.–8. 2., 1 492 Kč | 16 h more at the destination for 154 Kč |
| Praha → Řím (FCO) 4.–8. 2., Smartwings 3 184 Kč | CIA 5.–9. 2., 1 338 Kč | 1 846 Kč cheaper; the different arrival airport is stated |
| Katovice → Manchester 11.–13. 12., 1 622 Kč | Praha 10.–12. 12., 1 227 Kč | ~895 Kč cheaper after the estimated ground cost (only when PRG is among the user's airports) |
| Praha → Manchester 12.–14. 12., 1 885 Kč | 10.–12. 12., 1 227 Kč | 658 Kč cheaper, same length |

The previous phase already chose a practical headline per destination (for example, London 974 Kč on day flights over
882 Kč with a midnight arrival). This phase adds the explicit comparison on the detail page.

## Airport intelligence (real catalogue)

| Airport | Destinations | Only from here |
|---|---|---|
| PRG | 45 | 16 |
| VIE | 38 | 7 |
| KTW | 9 | 0 |
| BTS | 8 | 4 (Lamezia, Tirana, Trapani, Warsaw) |
| BRQ / PED / OSR | 2 each | 0 |

PRG ∩ VIE: 28 destinations. Across the 34 destinations served from two or more airports, the cheapest option after
the estimated ground cost is PRG 17, VIE 11, BTS 2, KTW 2, OSR 1, PED 1. VIE is often the cheapest fare but not the
cheapest trip. Regional airports are underserved by the provider (few priced routes), not by Tripwise's allocation.
The ground-cost table (`AIRPORT_COST_PROFILES`) is a fixed estimate from one home location, so airport savings are
always worded as "asi" and shown with the travel time.

## API economics (section 16)

**Measured** (ledger, 13 interactive searches that reached SerpApi): 2.3 paid credits per search on average (1–6).
12 of 60 requests were cache hits. Eurotrip: cap 6 credits (the live validation used 7). Watch evaluation: 0 credits
(catalogue only, by design). Full discovery scan: ≤ 15 credits. **Not measured**: the share of searches served
entirely from the catalogue (catalogue-served searches never reach the ledger). That needs a counter, listed in the
backlog.

**Pricing** (checked 2026-12-04 via SerpApi's pricing page and third-party summaries): Free 250 / month; Starter
$25 / 1 000; Developer $75 / 5 000; Production $150 / 15 000; Big Data $275 / 30 000; Searcher $725 / 100 000. Only
the first tiers were confirmed on the official page. Retention and redistribution of SerpApi results still need a
legal check (docs/SERPAPI.md).

**Model** (assumptions: one Eurotrip per month for 20 % of users, one price verification of 2 credits per user per
month, maintenance 130 credits / month below 500 users (two full scans a week) and 450 above (daily)):

| Users | Low (4 searches, 60 % from catalogue) | Medium (10 searches, 30 %) | High (25 searches, 0 %) |
|---|---|---|---|
| 20 | 268 credits → $25 plan | 516 → $25 | 1 344 → $75 |
| 100 | 818 → $25 | 2 060 → $75 | 6 200 → $150 |
| 500 | 3 890 → $75 | 10 100 → $150 | 30 800 → $725 |
| 1 000 | 7 330 → $150 | 19 750 → $275 | 61 150 → $725 |
| 5 000 | 34 850 → $725 | 96 950 → $725 | > 100 000 |

Users a budget supports (medium / low): 250 credits → 6 / 17; 1 000 → 45 / 126; 5 000 → 252 / 707; 15 000 → 770 / 2 161.

Conclusions:
- The Free plan cannot support even a 20-person beta with medium use. Beyond about 15 light users, free operation is
  unrealistic.
- At 500+ users, the cost per medium user is about $0.15–0.30 a month, well below 79 Kč (~$3.4).
- The catalogue share is the biggest lever.
- Suggested limits: free = catalogue, detail, alternatives and watches (all 0 credits) plus about 3 live searches a
  month; premium = about 20 live searches plus 2 Eurotrips. All are assumptions until real usage is logged.

## Browser QA (production build, port 3171, dummy key, daily limit 1, scratch data)

- Snapshot API: only the PED → Alicante offer got a label ("Mimořádná příležitost"), from 8 labelled QA-only fixture
  offers added to the scratch copy. The real catalogue alone yields none.
- Catalogue card: the Alicante card headlines the cheapest date (KTW, stale), which correctly has no label.
- Detail: "Stojí za zvážení" showed "Odlet o 3 dny dříve, úspora 875 Kč". Clicking it switched the date, URL and price,
  and the label appeared with its full basis sentence.
- Real offer (Catania, no fixtures): "O 2 noci delší pobyt a o 250 Kč levněji", checked on desktop and on mobile
  375 × 812 (no horizontal overflow).
- The SerpApi usage ledger in the scratch copy was byte-identical before and after: 0 requests.

## Remaining backlog (priority = user value × evidence / effort, cost, risk)

1. Count catalogue-only and cache-served searches (needed for the economics model; no API cost, low risk).
2. Long-haul fallback via Google Flights to hubs (Explore regions empty; ~2–4 credits per scan; medium risk).
3. Price labels need data: re-observe the same routes over weeks (scan frequency) before labels can appear. The
   thresholds are ready.
4. Personal ground-cost settings (home location) so airport comparisons fit every user.
5. Feed price evidence into Eurotrip leg ranking once the flexible-search branch is merged.
6. Phase 2 leftovers: weekday / time filters, return bound for "Nejpozději", SUF / TPS / BFS metadata.
