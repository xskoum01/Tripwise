# Tripwise — Next Steps

## After the discovery redesign (December 2026)

- **Scheduled discovery**: call `POST /api/discovery/scan` from a cron/worker (keep the cooldown), then add notifications for watched trips.
- **Hosted persistence**: implement `DocumentStore` on SQLite/Postgres/KV so the catalogue works on serverless or multi-instance hosting; move favourites server-side once there are accounts.
- **Broader priced coverage**: official Kiwi/Skyscanner/Duffel-live credentials would add non-Ryanair routes and verified prices (paid services need approval).
- **Photo licences**: confirm the origin/licence of the five design photos (`docs/ASSETS.md`); add curated photos for the most frequent destinations.
- **Targeted re-checks**: re-verify watched routes directly (needs a provider that supports fixed destinations).
- **Tests**: add a unit test runner for `lib/discovery/*`, `lib/accommodation/booking.ts` and `lib/flights/flightLink.ts`.
- **Booking.com params**: re-verify periodically (last check 2026-12-02).


## P0 — Immediate / Blocking

### QA: Test airline search links
- Go through AirlineQAPanel in dev mode.
- Mark each link as `manual-ok` or `manual-broken`.
- Fix or remove broken links in `airlineLinks.ts`.
- Priority: Ryanair, Wizz Air, easyJet, Vueling.

### Test Ryanair unofficial results end-to-end
- Enable `ENABLE_RYANAIR_UNOFFICIAL_PROVIDER=true` in `.env.local`.
- Run test queries (sea, July, from PRG/VIE).
- Verify: prices parse correctly, links open correct Ryanair search, not blocked.
- Document known failure modes (geo-blocking, CAPTCHA, schema changes).

---

## P1 — Important / Near-term

### Improve Wizz/easyJet/Vueling search links after QA
- After QA pass, update URL templates in `airlineLinks.ts` for any broken links.
- Validate: date format, origin/dest IATA codes, passenger count params.

### Better result sorting UI
- Currently sort is fixed (score-based with price tiebreak).
- Add sort toggle in UI: Best match / Cheapest / Best weather / Most comfortable.
- No new backend work — just expose `byPrice`, `byComfort` sort variants.

### Export/import saved searches
- Add JSON export button to `SavedSearches` component.
- Add JSON import (file picker or paste).
- Format: array of `{ wish, parsedRequest, savedAt }`.

---

## P2 — Future Research

### Wizz Air unofficial research provider
- Similar approach to ryanair-unofficial.
- Research Wizz public endpoints — check terms, stability, rate limits.
- Only implement if endpoint is stable and personal/non-commercial use is acceptable.

### Travelpayouts/Aviasales cached provider
- Done 2026-12-05: benchmark, adapter fixes and safeguards — see `docs/TRAVELPAYOUTS.md`
  and `docs/qa/travelpayouts-2026-12-05/`.
- Open: confirm storage/redistribution of Data API results with Travelpayouts support
  before any public deployment that keeps cached prices; decide on affiliate links.

### Scheduled rerun / notifications
- Use `BatchRunPanel` + browser notifications or email.
- Trigger: manual button or scheduled interval.
- Alert when: new results appear below budget, price drops.
- Needs backend persistence (currently localStorage only).

---

## Notes

- Do not add P2 items without validating P0/P1 first.
- Each provider addition requires a safety review (see `SAFETY_RULES.md`).
- Budget semantics (`budgetType`) are now implemented — test all three cases before shipping any budget-related changes.
