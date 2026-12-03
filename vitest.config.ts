import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Tests must never reach the real SerpApi: all fetches are mocked per test.
    env: { SERPAPI_API_KEY: "", DISCOVERY_DATA_DIR: ".data-test" },
  },
});
