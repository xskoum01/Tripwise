# E2E QA — 2026-12-04

Build: `main` 71c61dc (after PRs #17–#24), `next start` on a local port, isolated data dir copy,
`SERPAPI_DAILY_LIMIT=1` (already reached → **every paid call blocked**), `OPEN_JAW_ENABLED=true`.
Browser: Claude desktop built-in browser (Chromium), desktop 1024–1280 px, mobile 375×812 and 360×740.

**Data sources.** Journeys use the real stored catalogue and the two Eurotrip itineraries produced by live
searches earlier the same day (authorised credits). Journey C uses a **deterministic fixture** injected in the
page (`fetch` stub for `/api/trips/open-jaw`, prices invented for the test, not provider data). No paid
request was made during the E2E run (ledger checksum unchanged before/after).

| Journey | Result | Notes |
|---|---|---|
| A — European city break | PASS | Variant switch updates URL, price, budget, hero, links; mixed-airline split; save/watch persist after reload; date switch |
| B — Exotika | PARTIAL | Exotika filter empty state correct; "Srí Lanka na 2 týdny v únoru z Prahy" parses (Kolombo, 13–15 nocí, 1.–28. 2., Praha); paid search blocked with a clear message. **No long-haul offers in the catalogue** (no live long-haul scan yet) → long-haul detail, layovers and accommodation link not exercised. Defect fixed: unrelated "Ryanair PRG → AGP" link (PR #23) |
| C — Alternative return airport | PASS (fixture) | Economics match a hand calculation (2 adults: baseline 7 258 Kč; VIE 6 300 Kč incl. 900 Kč ground → recommended, saving 958 Kč; BRQ +242 Kč → not worth; flexible → uncertain); preference switch recomputes locally (1 request); one-way links carry route/date/adults; reopen does not auto-fetch. Feature stays **off** in production config |
| D — Eurotrip | PASS | Legacy slug → canonical; chronology 1.→6.→10. 3. (5 + 4 nights); 486 + 448 + 2 045 = 2 979 Kč; totals 17 279 / 34 558 Kč; Booking.com dates match stays; save + watch (button becomes a link → no duplicates); search shows budget-blocked message |
| E — Watchlist | PASS | Destination / holiday / opportunity / exact / Eurotrip rules; deterministic match (Kypr ≤ 3 000 Kč → Pafos, Larnaka); read → badge "1 nová příležitost"; pause/resume; edit (≤ 2 000 Kč drops Larnaka); persistence and no repeated alerts after reload; duplicate prevention (fixed in PR #24) |
| F — Settings | PASS | PRG+BRQ, 3 adults, Komfort → search chips "Odlet Praha, Brno", Booking `group_adults=3` + premium filter, estimate 10 429 → 15 229 Kč; homepage catalogue identical (64 cards, same order) |
| G — Routing | PASS | `/hledat` `/hlidac` `/oblibene` `/nastaveni` `/vylet/<id>` `/eurotrip/eurotrip-<id>` → 308; unknown trip 404; unknown Eurotrip noindex + local fallback; share passes the variant URL; back/forward restores the selected variant; titles per page; SVG + apple icons |

**Mobile (375 / 360 px):** no horizontal overflow on 9 pages; bottom navigation; horizontally scrolling
variant cards; watch menu and rule editor (native modal `<dialog>`, Escape closes, focus returns to the trigger);
rule editor actions reachable above the bottom bar.

**Diagnostics:** no hydration errors or unhandled exceptions; only console errors are the expected 429s of the
deliberately blocked paid calls; no duplicate API calls (trip / Eurotrip / home: 0 API calls on load,
watchlist: 1 free catalogue read).

**Security:** SerpApi key not in `.next/static`, `.next/server`, logs, git history, tracked files, docs or data;
no `serpapi.com/search` URL in client bundles; `/admin` and admin APIs 404 in production; malformed input to
open-jaw / Eurotrip / refresh-leg APIs → 400/404 without paid calls; client-supplied credit caps ignored.

## Follow-up: live long-haul scan (2026-12-04, 09:21 UTC)

Authorised up to 4 credits. Ran the `asia` discovery profile through the scan pipeline with a hard cap of 2
credits (the app's daily limit had 3 left after a separate 6-credit Eurotrip search at 09:12 UTC on the dev
server). Explore `PRG` and `VIE` → `arrival_area_id=/m/0j0k`, 2 weeks, any month — the same request that
returned 99 destinations earlier that day — both answered **"Fully empty"** (2 credits charged, 0 offers).
Stopped instead of retrying blindly. Journey B stays PARTIAL; long-haul discovery depends on a provider
response that is currently unreliable.

## Defects found and fixed

| # | Defect | Fix |
|---|---|---|
| 1 | Catalogue re-stamped stale prices as fresh | PR #22 |
| 2 | Airline links suggested unrelated routes for a specific destination (Colombo → "Ryanair PRG → AGP") | PR #23 |
| 3 | Czech plurals: "1 aktivních hlídačů", "Denní limit 1 dotazů" | PR #23 |
| 4 | Manual rule editor created duplicate rules | PR #24 |
| 5 | Open-jaw hid the budget-blocked reason | PR #24 |
| 6 | "Zpáteční letenka Prahy", "návrat do Praha" | PR #24 |

## Open observations (not fixed)

- Open-jaw API with an offer id no longer in the catalogue answers "SerpApi odmítlo dotaz" (detail is correct);
  unreachable from the UI.
- An unread event stays listed after editing its rule so that the offer no longer matches.
- `defaultSearchRequest.maxBudget = 7000` shows as a "Rozpočet 7 000 Kč" chip for wishes without a budget
  (pre-existing behaviour, removable chip).
- Favourite cards use the catalogue's default cost estimate, the detail uses personal preferences.
- `/favicon.ico` is 404 (pages declare `icon.svg`).

## Screenshots

`home-desktop.jpg`, `B-exotika-empty-state.jpg`, `B-search-catalogue-results.jpg`, `C-openjaw-fixture.jpg` (fixture data),
`D-eurotrip-form.jpg`, `D-eurotrip-detail-desktop.jpg`, `E-watchlist.jpg`, `F-settings.jpg`, `M-home-375.jpg`,
`M-trip-variants-flight-375.jpg`, `M-watch-menu-375.jpg`, `M-rule-editor-375.jpg`.
