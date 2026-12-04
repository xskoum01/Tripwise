# Eurotrip – flexibilní vyhledávání: QA 2026-12-04

Větev `feature/eurotrip-flexibility`. **Žádné živé SerpApi kredity nebyly použity** (kontrolní součet
ledgeru beze změny). QA server běžel s neplatným klíčem `SERPAPI_API_KEY=qa-dummy-not-a-key`
a `SERPAPI_DAILY_LIMIT=1`, takže skutečné odeslání formuláře skončí hláškou o vyčerpaném rozpočtu.

**Data ve výsledcích jsou testovací (fixture), ne skutečné nabídky.** Karty výsledků vznikly
podvrženou odpovědí `/api/eurotrip/search` v prohlížeči (stub `fetch`); detailní stránky ukazují dvě
fixture itineráře (`6c4483c3`, `8b089682`, `source: "fixture"`) uložené jen do kopie datového
adresáře QA serveru. Ceny ani termíny na snímcích nejsou ověřené u aerolinek.

| Snímek | Co ukazuje |
|---|---|
| 01-desktop-formular.jpg | Nový formulář (desktop, výchozí hodnoty) |
| 02-desktop-souhrn.jpg | Dynamický souhrn a CTA „Najdi mi Eurotrip“ |
| 03-desktop-dalsi-moznosti.jpg | Rozbalené „Další možnosti“ |
| 04-validace.jpg | Validace před odesláním (bez síťového požadavku) |
| 05-rezim-mesic.jpg | Režim „V konkrétním měsíci“ (měsíce s rokem) |
| 06-rezim-obdobi.jpg | Režim „V období od – do“ |
| 07-vycerpany-rozpocet.jpg | Skutečné odeslání: rozpočet vyčerpán, žádné placené volání |
| 08-nacitani.jpg | Stav načítání |
| 09-vysledky-fixture.jpg | Výsledky (fixture): poznámka o pokrytí letišť, návrat do Vídně |
| 10-detail-navrat-vieden.jpg | Detail: jiné letiště návratu + řádek nákladů na cestu mezi letišti |
| 11-legacy-detail.jpg | Stará URL `/eurotrip/eurotrip-0f313cfc` → kanonická adresa |
| 12–15 | Mobil 375 px: formulář, další možnosti, výsledky (fixture), detail; bez vodorovného přetečení |

Desktopové snímky 01–06 vznikly před drobnou úpravou popisků stepperů (teď „Nejméně/Nejvíce nocí“,
„Nejméně/Nejvíce destinací“) a formátu data v nápovědě (teď bez dne v týdnu, „6. 12. 2026“);
aktuální podoba je na mobilních snímcích 12–13. Funkčně se nic nezměnilo.

## Starý vs. nový plánovač na stejných datech (fixture, mock provider)

| Scénář | Starý | Nový |
|---|---|---|
| Nahraná data, 2 destinace | PRG>BCN>MXP>PRG 2 289 Kč, 6 kreditů | totožné |
| Nahraná data, 3 destinace | prázdné | prázdné |
| Větvící se svět | 2 dest.: 1 trasa 3 500; 3 dest.: 1 trasa 2 850 (2 hledání × 6 kreditů) | jedno hledání 2–4, 6 kreditů: 4 trasy v hloubkách 2/3/4 |
| PRG+VIE, flexibilní návrat | VIE>BCN>MXP>VIE 1 690 | totožné |
| Náhodné světy ×40, 2–2 | 7 hledání s trasou, 188 kreditů | 8, 188 |
| Náhodné světy ×40, 3–3 | 3, 176 | 4, 187 |
| Náhodné světy ×40, 2–3 | — | 12 hledání, 14 tras, 211 kreditů |
| Náhodné světy ×40, 2–4 | — | 9 hledání, 11 tras, 209 kreditů |

Kredity v tabulce jsou simulované (mock `CreditMeter`), ne skutečná spotřeba.
