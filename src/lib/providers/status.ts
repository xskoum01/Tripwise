import { getServerEnv } from "@/lib/config/env";
import { getIgnavConfig, isIgnavActive } from "@/lib/ignav/config";
import { getSerpApiConfig } from "@/lib/serpapi/config";
import type { ProviderStatus } from "@/lib/search/types";

export function getProviderStatuses(): ProviderStatus[] {
  const env = getServerEnv();
  const isDevelopment = process.env.NODE_ENV !== "production";

  const serpapiKey = Boolean(getSerpApiConfig().apiKey);
  const serpapiOn = serpapiKey && process.env.SERPAPI_ENABLED !== "false";
  const ignav = getIgnavConfig();
  return [
    {
      name: "serpapi-explore",
      configured: serpapiKey,
      enabled: serpapiOn,
      mode: "indicative",
      message: serpapiOn
        ? "Google Travel Explore přes SerpApi — flexibilní hledání a objevování (orientační ceny, placené kredity)."
        : "Nastav SERPAPI_API_KEY pro Google Travel Explore a Google Flights přes SerpApi.",
    },
    {
      name: "serpapi-flights",
      configured: serpapiKey,
      enabled: serpapiOn,
      mode: "indicative",
      message: serpapiOn
        ? "Google Flights přes SerpApi — konkrétní destinace, časy, čísla letů a zpáteční lety (placené kredity)."
        : "Nastav SERPAPI_API_KEY pro Google Flights přes SerpApi.",
    },
    {
      name: "skyscanner-live",
      configured: Boolean(env.skyscannerApiKey),
      enabled: Boolean(env.skyscannerApiKey),
      mode: "verified",
      message: env.skyscannerApiKey ? "Skyscanner Live Prices API key configured." : "Set SKYSCANNER_API_KEY to enable verified live flight results.",
    },
    {
      name: "skyscanner-indicative",
      configured: Boolean(env.skyscannerApiKey),
      enabled: Boolean(env.skyscannerApiKey),
      mode: "indicative",
      message: env.skyscannerApiKey ? "Skyscanner Indicative Prices can be used for inspiration results." : "Set SKYSCANNER_API_KEY to enable indicative inspiration results.",
    },
    {
      name: "duffel",
      configured: Boolean(env.duffelAccessToken),
      enabled: Boolean(env.duffelAccessToken),
      mode: env.duffelMode === "test" ? "demo" : "verified",
      message: env.duffelAccessToken
        ? env.duffelMode === "test"
          ? "Duffel test token nakonfigurovaný. Výsledky jsou sandbox data – ne reálné letenky. Nastav SHOW_DUFFEL_TEST_RESULTS=true pro zobrazení v UI."
          : "Duffel live token nakonfigurovaný. Výsledky jsou ověřené nabídky."
        : "Set DUFFEL_ACCESS_TOKEN to enable Duffel offers.",
    },
    {
      name: "kiwi",
      configured: Boolean(env.kiwiApiKey),
      enabled: Boolean(env.kiwiApiKey),
      mode: "verified",
      message: env.kiwiApiKey
        ? `Kiwi/Tequila key configured via ${env.kiwiApiKeySource}; live search enabled.`
        : "No Kiwi/Tequila key found (KIWI_API_KEY, TEQUILA_API_KEY, KIWI_TEQUILA_API_KEY); live search disabled.",
      ...(isDevelopment && {
        diagnostics: {
          keyLength: env.kiwiApiKey?.length ?? 0,
          envVarName: env.kiwiApiKeySource,
        },
      }),
    },
    {
      name: "ryanair-deeplink",
      configured: true,
      enabled: true,
      mode: "search",
      message: "Generates search links only. It never verifies Ryanair availability and never scrapes.",
    },
    {
      name: "ryanair-unofficial",
      configured: env.enableRyanairUnofficial,
      enabled:
        env.enableRyanairUnofficial &&
        (process.env.NODE_ENV !== "production" || env.allowUnofficialInProduction),
      mode: "unofficial",
      message: env.enableRyanairUnofficial
        ? "Neoficiální Ryanair zdroj pro osobní použití. Dostupnost a cenu vždy ověř u dopravce."
        : "Set ENABLE_RYANAIR_UNOFFICIAL_PROVIDER=true for personal-use Ryanair fare discovery (unofficial, no guarantees).",
    },
    {
      name: "travelpayouts",
      configured: Boolean(env.travelpayoutsToken),
      enabled: Boolean(env.travelpayoutsToken),
      mode: "indicative",
      message: env.travelpayoutsToken
        ? "Travelpayouts / Aviasales Data API: orientační ceny z mezipaměti (až ~48 h), mnoho aerolinek vč. Wizz Air a Smartwings."
        : "Nastav TRAVELPAYOUTS_API_TOKEN (zdarma po registraci na travelpayouts.com) pro orientační ceny dalších aerolinek.",
    },
    {
      name: "ignav",
      configured: Boolean(ignav.apiKey),
      enabled: isIgnavActive(ignav),
      mode: "indicative",
      message: isIgnavActive(ignav)
        ? `Ignav: živé ceny konkrétních letů a cenový kalendář pro konkrétní destinaci (záložní zdroj, max. ${ignav.maxRequestsPerSearch} dotazy na hledání, placené po vyčerpání bezplatných dotazů).`
        : ignav.apiKey
          ? "Ignav má klíč, ale je vypnutý — nastav IGNAV_ENABLED=true."
          : "Nastav IGNAV_API_KEY a IGNAV_ENABLED=true pro živé ceny konkrétních letů (Ignav).",
    },
    {
      name: "open-meteo",
      configured: env.openMeteoEnabled,
      enabled: env.openMeteoEnabled,
      mode: "enrichment",
      message: env.openMeteoEnabled ? "Weather enrichment is enabled." : "Set OPEN_METEO_ENABLED=true to enable weather enrichment.",
    },
    {
      name: "mock",
      configured: env.enableMockProvider,
      enabled: env.enableMockProvider,
      mode: "demo",
      message: env.enableMockProvider ? "Demo mock provider enabled. Results are not real offers." : "Set ENABLE_MOCK_PROVIDER=true to show explicit demo data.",
    },
    {
      name: "airline-search-link",
      configured: true,
      enabled: env.enableAirlineSearchLinks,
      mode: "search-only",
      message: env.enableAirlineSearchLinks
        ? "Generuje ověřovací odkazy na low-cost/leisure aerolinky. Nevrací cenu ani ověřenou dostupnost."
        : "Set ENABLE_AIRLINE_SEARCH_LINKS=true to enable manual-verification links for low-cost airlines.",
    },
  ];
}
