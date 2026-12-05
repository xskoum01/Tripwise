# Travelpayouts affiliate options — research 2026-12-05 (nothing activated)

Sources: travelpayouts.com/en/offers/* pages (fetched, © 2011–2026) **[page]**;
support.travelpayouts.com answered automated fetches with HTTP 403, so help-centre
facts come from search snippets or the help centre's public JSON **[snippet]**
and must be re-checked in the dashboard. Programs and rates change often.

## Joining

- One account, then a *Project* per traffic source (website, social account,
  newsletter) **[snippet]**. Some brands moderate projects (≈ 2–3 business days;
  type, topic, geography and audience size can lead to rejection) **[snippet]**.
- A traffic minimum of ~1 000 active users/month for websites is reported
  **[snippet]**; some flows require domain verification **[snippet]**.
- **Tripwise today (local, not public): Aviasales-type programs are usable right
  after registration; Booking.com, Expedia and other moderated brands need a
  published site with real traffic.** [inference]
- Payouts monthly; minimums e.g. PayPal USD 50, bank transfer USD/EUR 400 **[snippet]**.

## Tracking and deep links

- `marker` = partner ID, required in every link; SubID after a dot
  (`123456.tripwise-detail`) or `sub_id` in the Links API — reportable **[snippet]**.
- Redirect format `https://tp.media/r?marker=…&p=<program>&u=<encoded target>` **[snippet]**.
- Links API `POST https://api.travelpayouts.com/links/v1/create` with `trs`
  (project id), `marker`, `shorten`, `links:[{url, sub_id}]` (≤ 10 per call; brand
  must already be connected) **[snippet]**.
- Aviasales search deep link `https://www.aviasales.com/search/PRG1506BCN22061`
  (origin, DDMM, destination, DDMM, adults) — the Data API returns exactly such
  paths **[docs][live]**. Whether appending `?marker=` directly is credited is
  **unverified**; the documented way is tp.media / Links API.

## Programs

| Category | Program | Commission | Cookie | Approval | Deep links |
|---|---|---|---|---|---|
| Flights | Aviasales | 40 % of Aviasales revenue (≈ 1.1–1.3 % of ticket) | 30 d | tools right after registration **[page]** | yes (search path) |
| Flights/hotels | Trip.com | hotels 5.5 %, intl. flights 1 %, activities 3.6 %, cars 4.5 % | 30 d | not stated | not stated |
| Accommodation | Booking.com | 4–5 % of stay; €1.5 per flight | session | manual (~3 d), content sites only **[page]** | yes, no iframes |
| Accommodation | Agoda | 6 % | 1 d | not stated | any page via Links tool |
| Accommodation | Expedia / Hotels.com / Vrbo | ≈ 4.2–6.7 % / 3.6 % / 1.8 % | 7 d | Expedia team approves **[snippet]** | – |
| Accommodation | Hotellook | **shut down 20 Oct 2025** **[snippet]** | – | – | – |
| Car rental | DiscoverCars | 60 % of their commission + 25 % FullCoverage | 365 d | – | location pages |
| Car rental | Localrent | 50 % of revenue (≈ €20/order), covers CZ | 30 d | – | – |
| Car rental | EconomyBookings, QEEQ | figures conflict (unverified) | – | – | – |
| eSIM | Airalo / Yesim / Saily | 12 % / 18 % / 15 % | 30 / 90 / 30 d | – | generator after joining |
| Activities | GetYourGuide / Tiqets / Klook / WeGoTrip | 8 % / 3.5–8 % / 5 % / 20–41.5 % | 31 / 30 / 30 / 30 d | GYG reviews applications | yes (GYG, Tiqets) |
| Insurance | EKTA / VisitorsCoverage | 20 % / $1–100 per policy | – / 30 d | – | – |
| Insurance | SafetyWing | not on Travelpayouts (own Ambassador program) | – | – | – |

## Compatibility with current Tripwise booking links

Tripwise links to airlines (exact or search pages), Google Flights and
comparison sites (Skyscanner, Kiwi.com, Pelikán). None earns commission. An
Aviasales link could be offered as an *additional* comparison/booking option on
the trip detail (the Data API already supplies the search path); airline links
must stay primary because they show the real fare. Accommodation, car, eSIM and
activity widgets would be new sections, not replacements. **No program was
joined, no marker set, no link replaced.**
