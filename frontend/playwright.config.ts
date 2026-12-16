import { defineConfig, devices } from "@playwright/test";
import { API_URL, FRONTEND_PORT, FRONTEND_URL } from "./e2e/support/env";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/support/stack.ts",
  fullyParallel: true,
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: FRONTEND_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The production build, so the CSP is the one users get.
    command: `npx next start --port ${FRONTEND_PORT}`,
    url: FRONTEND_URL,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { NEXT_PUBLIC_API_URL: API_URL },
  },
});
