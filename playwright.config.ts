import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/global-teardown.ts",
  timeout: 45000,
  retries: 0,
  use: {
    baseURL: process.env["PLAYWRIGHT_BASE_URL"] ?? "http://localhost:8080",
    headless: true,
    channel: "chrome",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "Smoke",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
