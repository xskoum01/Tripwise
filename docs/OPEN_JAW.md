# Alternative return airports (open-jaw)

Status (2026-12-05): **implemented, provider call live-verified, switched off by default**
(`OPEN_JAW_ENABLED=false`; set it to `true` per deployment). Since 2026-12-05 a comparison asks for the home
airport plus **one** alternative (two arrival airports per request — the verified shape), see below.

## What it does

On the trip detail page, under "Tvůj let": **"Návrat na jiné letiště"**. Same-airport return stays the
default; nothing is fetched until the user clicks "Porovnat návrat".

* **Return airport**: one of the nearby airports with a known ground link (sorted by travel time, up to 4
  offered, one compared at a time).
* **Transport home**: `Veřejnou dopravou` (transfer from the return airport to the departure city),
  `Auto na letišti odletu` (the same transfer is mandatory: the car has to be collected),
  `Domluvím si to` (transport cost not counted → never a promised saving).
* **Prices**: two Google Flights one-way searches, ≤ 2 credits (`OPEN_JAW_MAX_CREDITS`):
  origin → destination on the departure date, and destination → origin + chosen airports on the return
  date (one request, comma-separated `arrival_id`; every flight keeps the airport it really lands at).
  Never half of a round-trip price.
* **Verdict per airport** (`lib/openJaw/economics.ts`): `Vyplatí se` only when the saving after ground
  transport is ≥ 300 Kč **and** ≥ 10 % of the round trip, the extra time is ≤ 5 h and the transport cost
  is known. Otherwise `Nevyplatí se` or `Nejisté` (unknown transport / flexible arrangement). The pair of
  one-way tickets back to the departure airport is shown for comparison (`Stejné letiště`).
* Changing travellers or the transport preference recomputes locally — no new request.

## Ground transport

`lib/openJaw/groundTransport.ts`: rough public-transport estimates between PRG, VIE, BRQ, PED, BTS,
OSR, KTW (airport to airport, fare per person and door-to-door time). They are estimates, labelled as
such in the UI; unknown pairs are "unknown", never 0. Override: `OPEN_JAW_GROUND_TRANSPORT="PRG-VIE:450:270,…"`.

## Data integrity

The comparison is a read-only view next to the catalogue offer: it creates no catalogue entry and does
not change the offer's id, public URL, deduplication, flight variants, price history, favourites, watch
rules or price refresh. Each option links to two one-way searches (airline or Google Flights,
`lib/eurotrip/legLinks.ts`); the UI says they are two separate tickets.

## Live checks

| When | Request | Result |
|---|---|---|
| 2026-12-04 | `google_flights`, `type=2`, STN → `PRG,PED,BRQ,OSR,VIE` (five airports), 2027-01-30 | "Fully empty" (1 credit) |
| 2026-12-05 | STN → `PRG` (single airport), same date | 7 flights, from 615 Kč (1 credit) |
| 2026-12-05 | PRG → `BCN`, 2027-02-12 | 8 flights, from 998 Kč (1 credit) |
| 2026-12-05 | BCN → `PRG,VIE` (two airports), 2027-02-19 | 10 flights: 5 to PRG (from 1 342 Kč), 5 to VIE (from 1 098 Kč) (1 credit) |

One-way Google Flights works, and so does a two-airport `arrival_id`; the five-airport list (or that moment)
did not. The comparison therefore sends home + one alternative (`OPEN_JAW_MAX_ALTERNATIVES = 1`), still ≤ 2
credits. The two-airport answer is a test fixture (`lib/openJaw/__tests__/flights-oneway-bcn-prg-vie.json`).
The end-to-end comparison on a trip detail page was not run live (it would only repeat these two calls).
