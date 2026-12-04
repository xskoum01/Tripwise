# Watchlist QA — 2026-12-04

Production build (`next start -p 3107`) from `feature/watchlist-opportunities`, dummy `SERPAPI_API_KEY`,
`SERPAPI_DAILY_LIMIT=1`, `DISCOVERY_DATA_DIR` = scratch copy of the local catalogue. Playwright, desktop
1440×1000 and mobile 375×812. No live provider credits spent.

All watches were created through the real form (preferences: PRG + VIE, 2 adults):

| # | Watch | Generated name | Result |
|---|---|---|---|
| 1 | Pardubice, < 2 000 Kč | Levné lety z Pardubic do 2 000 Kč | 2 matches, 2 "Nová nabídka v limitu" events |
| 2 | Barcelona, June | Barcelona v červnu | 0 matches (no June offers in the catalogue) |
| 3 | Moře, 15. 6.–31. 8. 2027, 5–10 nights | Letní dovolená u moře | 2 matches |
| 4 | Srí Lanka, < 12 000 Kč, from 10 nights | Srí Lanka do 12 000 Kč | Europe + Srí Lanka conflict blocked, fixed via button; 0 matches (no long-haul offers) |
| 5 | Evropa, Víkendy | Levné eurovíkendy | 48 matches |
| 6 | Za teplem, 10. 12. 2026–28. 2. 2027 | Za teplem v zimě | 1 match (Larnaka) |
| 7 | All 7 airports, long-term | Výhodné cestovní příležitosti | 181 matches, no events (no price limit) |
| 8 | Exact flight PED → ALC from the trip bell, target 1 100 Kč | Pardubice → Alicante, 8.–15. 1. | Card with target, thresholds, 1 observation |

Also checked: edit keeps the auto name in sync (Barcelona v červnu → v červenci) and keeps a custom name
(“Moje Barcelona”) after another change; pause → "Pozastavené a ukončené" → resume; "Ukončit" asks for
confirmation and moves the watch to the collapsed section; everything survives a reload; "Zobrazit nabídky"
shows freshness, per-person and per-group prices and the history note; the bell menu offers "Tento
konkrétní let / Tuto destinaci i v jiných termínech / Podobné výlety" and switches to "Tento let hlídáš".
Network on the watchlist and while creating/editing/checking: only `GET /api/discovery`. No horizontal
overflow on mobile (page and dialog).

Screenshots: `01`–`08` desktop, `09`–`11` mobile, `12` desktop with all 8 watches.
