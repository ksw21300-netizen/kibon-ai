import { defineConfig } from "@playwright/test";

/**
 * Requires a production build (the `npm run e2e` script builds first).
 * Runs on port 3100 so it does not clash with a dev server on port 3000.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  use: {
    baseURL: "http://localhost:3100",
    channel: "chrome",
    headless: true,
  },
  webServer: {
    command: "KIBON_DISABLE_LOOP_SCHEDULER=1 npm run start -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
