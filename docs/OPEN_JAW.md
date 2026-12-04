# Alternative return airports (open-jaw)

Status (2026-12-04): **implemented, switched off** (`OPEN_JAW_ENABLED=false`). The only live provider
check returned no results, see below.

## What it does

On the trip detail page, under "Tvůj let": **"Návrat na jiné letiště"**. Same-airport return stays the
default; nothing is fetched until the user clicks "Porovnat návrat".

* **Return airports**: nearby airports with a known ground link (sorted by travel time, max 4), selectable.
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

## Live check (1 credit)

| Request | Result |
|---|---|
| `google_flights`, `type=2`, STN → `PRG,PED,BRQ,OSR,VIE`, 2027-01-30 | "Google Flights hasn't returned any results for this query." (6.8 s) |

Not distinguished yet: the multi-airport `arrival_id` vs. the one-way Flights search itself (the same
call is used by Eurotrip's per-leg "Aktualizovat cenu", also not verified live). Before enabling:
1 credit for STN → PRG one-way (single airport), 1 credit for STN → `PRG,VIE`. If only the single
airport works, switch the service to one request per return airport (cap the alternatives at 2).
