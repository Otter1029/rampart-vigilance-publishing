// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { defineConfig, devices } from "@playwright/test";

const artifacts = process.env.M14_E2E_ARTIFACTS || "/opt/cursor/artifacts/m14-auth-e2e";
const gitSha = process.env.GIT_SHA || "uncommitted";
const runId = process.env.E2E_RUN || "1";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: `${artifacts}/playwright-report-${gitSha}-run${runId}.json` }]],
  outputDir: `${artifacts}/test-results`,
  use: {
    baseURL: "http://127.0.0.1:43124",
    trace: "retain-on-failure",
    screenshot: "on",
    video: "on",
    actionTimeout: 15_000,
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "node e2e/start-e2e.mjs",
    url: "http://127.0.0.1:43124",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      CYPRESSBOUND_PGLITE_DIR: ".pglite-e2e",
      CYPRESSBOUND_E2E: "1",
      CYPRESSBOUND_SECRETS_KEY: "11".repeat(32),
      CYPRESSBOUND_JWT_SECRET: "e2e-staff-jwt-secret",
      CYPRESSBOUND_CUSTOMER_JWT_SECRET: "e2e-customer-jwt-secret",
      CYPRESSBOUND_SINGLE_STORE_PILOT: "off",
      ENTITY1_INTAKE_EXEC_URL: "disabled",
    },
  },
});
