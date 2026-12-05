# Phase 4 — live credit log (authorised 20, floor 157)
### 2026-12-05T03:58Z — lh-explore-asia-cs (long-haul)
- Hypothesis: H1: the Asia Explore request (/m/0j0k) is answered with hl=cs (worked 03:32 UTC) but empty with hl=en (09:21 UTC); the tfs payload was identical.
- Charged: ledger 1, account 1 (left 177 → 176); budget used 1/1; cache: bypassed (noCache)
- Result: 22 offers — 99 destinations, 22 priced (5 s)
- Useful: TLV 2027-02-19 5260 Kč; AUH 2027-03-04 6003 Kč; DXB 2027-01-25 8395 Kč; DEL 2027-04-16 11457 Kč; BOM 2027-01-11 11856 Kč; BKK 2027-05-03 12446 Kč; HKT 2027-04-25 12670 Kč; HAN 2027-05-21 13526 Kč
- Decision rule: Priced destinations → run lh-explore-asia-en as the control. Empty → H1 rejected; long-haul Explore is unreliable regardless of hl, move to Google Flights seeds.

### 2026-12-05T03:59Z — lh-explore-asia-en (long-haul)
- Hypothesis: Control for H1: same request with the app default hl=en, run right after a successful hl=cs request.
- Charged: ledger 1, account 0 (left 176 → 176); budget used 1/1; cache: bypassed (noCache)
- Result: 46 offers — 99 destinations, 46 priced (2 s)
- Useful: AYT 2027-03-05 4275 Kč; TBS 2027-01-22 4621 Kč; TLV 2027-02-19 5260 Kč; AUH 2027-03-04 6003 Kč; DXB 2027-01-25 8395 Kč; BAH 2027-06-03 9892 Kč; DEL 2027-04-16 11457 Kč; BOM 2027-01-11 11856 Kč
- Decision rule: Empty while cs works → H1 confirmed: long-haul Explore uses hl=cs. Also works → empties are transient provider behaviour; keep hl, add seeds as a fallback.

### 2026-12-05T04:00Z — lh-scan-asia (long-haul)
- Hypothesis: H1b: the discovery 'asia' profile now fills the catalogue with real long-haul offers: PRG is served from the response just cached by lh-explore-asia-en (same cache key as the 09:21 empty run), VIE costs 1 credit.
- Charged: ledger 1, account 1 (left 175 → 174); budget used 1/2; cache: bypassed (noCache)
- Result: 56 offers — catalogue 194 → 250; steps [["asia:PRG","ok",0,28,28],["asia:VIE","ok",1,28,28]] (21 s)
- Useful: PRG>TBS Tbilisi 2027-01-22 14n 4621 Kč; PRG>TLV Tel Aviv 2027-02-19 13n 5260 Kč; PRG>AUH Abú Dhabí 2027-03-04 14n 6003 Kč; PRG>DXB Dubaj 2027-01-25 15n 8395 Kč; PRG>BAH Bahrain 2027-06-03 13n 9892 Kč; PRG>DEL Dillí 2027-04-16 13n 11457 Kč; PRG>BOM Bombaj 2027-01-11 13n 11856 Kč; PRG>BKK Bangkok 2027-05-03 15n 12446 Kč
- Decision rule: Long-haul offers in the catalogue → 'Za hranice Evropy', long-haul watches and search can work from the catalogue; long-haul discovery is a rotation problem, not a provider dead end.

### 2026-12-05T04:02Z — lh-calendar-prg-cmb (long-haul)
- Hypothesis: H3: the Flights Calendar returns a month of 14-night PRG–CMB prices for 1 credit (more observations per credit than Flights).
- Charged: ledger 1, account 0 (left 174 → 174); budget used 1/1; cache: bypassed (noCache)
- Result: 0 offers (2 s)
- Decision rule: Prices for many days → Calendar is the cheaper seed engine for long-haul observations. Empty → use Flights with exact dates.

### 2026-12-05T04:02Z — lh-flights-prg-bkk (long-haul)
- Hypothesis: H2: Google Flights (exact dates) returns long-haul round-trip prices for a seed destination even when Explore returns nothing.
- Charged: ledger 1, account 0 (left 173 → 173); budget used 1/1; cache: bypassed (noCache)
- Result: 12 offers — price_insights lowest 17527 Kč, typical [15000,19000] (2 s)
- Useful: PRG>DOH>BKK 17527 Kč 2 seg; PRG>SHJ>BKK 19915 Kč 2 seg; PRG>SHJ>BKK 20001 Kč 2 seg; PRG>AUH>BKK 21823 Kč 2 seg; PRG>AUH>BKK 23353 Kč 2 seg; PRG>AUH>BKK 23353 Kč 2 seg
- Decision rule: Priced options → seed rotation (one destination + date per credit) is a viable long-haul discovery strategy. Empty → long-haul stays search-only.

### 2026-12-05T04:02Z — ow-flights-prg-bcn (one-way)
- Hypothesis: H5: one-way Google Flights from a home airport to a major destination returns options (provider capability baseline).
- Charged: ledger 1, account 0 (left 172 → 172); budget used 1/1; cache: bypassed (noCache)
- Result: 8 offers — 8 legs normalised (4 s)
- Useful: PRG>BCN 2027-02-12 20:15 998 Kč; PRG>BCN 2027-02-12 11:05 1484 Kč; PRG>BCN 2027-02-12 21:00 1830 Kč; PRG>BCN 2027-02-12 10:45 1928 Kč; PRG>BCN 2027-02-12 09:35 2253 Kč; PRG>BCN 2027-02-12 11:35 2467 Kč
- Decision rule: Options → one-way supported; Eurotrip refresh-leg and open-jaw outbound are sound. Empty → one-way capability is not established.

### 2026-12-05T04:02Z — ow-flights-stn-prg (one-way)
- Hypothesis: H4: Google Flights one-way (type=2) works for a single arrival airport; the earlier empty STN→PRG,PED,BRQ,OSR,VIE call failed because of the multi-airport arrival list.
- Charged: ledger 1, account 1 (left 172 → 171); budget used 1/1; cache: bypassed (noCache)
- Result: 7 offers — 7 legs normalised (5 s)
- Useful: STN>PRG 2027-01-30 19:55 615 Kč; STN>PRG 2027-01-30 07:55 1347 Kč; STN>PRG 2027-01-30 10:55 5382 Kč; STN>PRG 2027-01-30 17:20 9876 Kč; STN>PRG 2027-01-30 07:30 12932 Kč; STN>PRG 2027-01-30 07:30 21289 Kč
- Decision rule: Options → one-way works; open-jaw must query one return airport per request (or ≤ 2). Empty → one-way Flights unreliable for this route/date, check BCN.

### 2026-12-05T04:03Z — ow-flights-bcn-multi (open-jaw)
- Hypothesis: H6: one-way with two comma-separated arrival airports returns flights to each airport (what open-jaw needs, with a short list).
- Charged: ledger 1, account 0 (left 170 → 170); budget used 1/1; cache: bypassed (noCache)
- Result: 10 offers — 10 legs normalised (2 s)
- Useful: BCN>VIE 2027-02-19 10:05 1098 Kč; BCN>PRG 2027-02-19 08:10 1342 Kč; BCN>VIE 2027-02-19 20:10 1454 Kč; BCN>PRG 2027-02-19 17:55 1684 Kč; BCN>PRG 2027-02-19 07:30 1806 Kč; BCN>PRG 2027-02-19 17:20 1953 Kč
- Decision rule: Both airports present → open-jaw can use ≤ 2 airports per request. Empty or one airport only → one request per airport.

### 2026-12-05T04:03Z — et-explore-bgy-ow (eurotrip)
- Hypothesis: H7: one-way Explore from BGY (Europe) is empty like the round-trip calls (3× empty), so Eurotrip onward legs from BGY need another engine.
- Charged: ledger 1, account 1 (left 169 → 168); budget used 1/1; cache: bypassed (noCache)
- Result: 25 offers (5 s)
- Useful: BGY>STN 2027-02-10 415 Kč; BGY>VIE 2027-02-01 415 Kč; BGY>CPH 2027-02-15 415 Kč; BGY>KRK 2027-02-02 415 Kč; BGY>NAP 2027-02-14 440 Kč; BGY>CGN 2027-02-14 440 Kč; BGY>PRG 2027-02-24 464 Kč; BGY>MLA 2027-02-20 488 Kč
- Decision rule: Empty → treat BGY (and VCE) as Explore-dead hubs: Calendar/Flights fallback or avoid as stops. Offers → BGY round-trip emptiness does not affect Eurotrip.

### 2026-12-05T04:04Z — et-search-prg-vie (eurotrip)
- Hypothesis: H8: a real Eurotrip search (PRG+VIE, next 3 months, 7–14 nights, 2–4 stops, min 2 nights per stop, prefer direct) finds complete itineraries within the 6-credit cap.
- Charged: ledger 6, account 5 (left 168 → 163); budget used 0/6; cache: bypassed (noCache)
- Result: 2 offers — credits 6/6, calls 6, cache 0, stopped -, complete 2, partial 13 (76 s)
- Useful: PRG>CIA 2027-01-22 | CIA>MAN 2027-01-30 | MAN>PRG 2027-02-02 = 1717 Kč; PRG>CIA 2027-01-22 | CIA>MAN 2027-01-30 | MAN>BCN 2027-02-01 | BCN>NAP 2027-02-03 | NAP>PRG 2027-02-05 = 3405 Kč
- Decision rule: Complete itineraries → planner validated live; record credits per itinerary. None → diagnostics decide (empty hubs, budget, horizon).

### 2026-12-05T04:05Z — obs-calendar-prg-bcn (price)
- Hypothesis: H9: the round-trip Calendar on a European direct route (PRG–BCN, 3 nights, nonstop, Feb 2027) returns a month of prices — the depth source the observation strategy relies on (Calendar was empty for PRG–CMB and on 2026-12-04).
- Charged: ledger 1, account 0 (left 162 → 162); budget used 1/1; cache: bypassed (noCache)
- Result: 26 offers (1 s)
- Useful: 2027-02-26→2027-03-01 1657 Kč; 2027-02-25→2027-02-28 1751 Kč; 2027-02-04→2027-02-07 1830 Kč; 2027-02-18→2027-02-21 1928 Kč; 2027-02-12→2027-02-15 1971 Kč; 2027-02-27→2027-03-02 2094 Kč
- Decision rule: ≥ 5 priced days → one Calendar credit gives route-period evidence; keep Calendar as the depth engine. Empty → depth must come from Ryanair fare finder (free) and Flights; revise the strategy.

### 2026-12-05T04:05Z — price-verify-prg-nap (price)
- Hypothesis: H10: an indicative Explore price in the catalogue (PRG–NAP 29.–31. 1. 2027, 1 599 Kč, observed 2026-12-03 19:40 UTC) still holds on Google Flights for the exact dates.
- Charged: ledger 1, account 0 (left 162 → 162); budget used 1/1; cache: bypassed (noCache)
- Result: 10 offers — cheapest 1747 Kč vs catalogue 1599 Kč (9 %) (2 s)
- Useful: 2027-01-29 20:25 1 seg 1747 Kč; 2027-01-29 12:30 1 seg 2287 Kč; 2027-01-29 06:45 3 seg 5135 Kč; 2027-01-29 06:45 3 seg 5563 Kč; 2027-01-29 06:10 3 seg 6553 Kč
- Decision rule: Within ±10 % → Explore prices are a fair 'orientační cena'; larger drift → shorten the Explore TTL or verify before labelling.

