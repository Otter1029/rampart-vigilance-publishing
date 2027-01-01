// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      CYPRESSBOUND_PGLITE_DIR: "memory",
      CYPRESSBOUND_SINGLE_STORE_PILOT: "off",
      CYPRESSBOUND_JWT_SECRET: "vitest-staff-jwt-secret",
      CYPRESSBOUND_CUSTOMER_JWT_SECRET: "vitest-customer-jwt-secret",
    },
    exclude: ["**/node_modules/**", "**/e2e/**"],
  },
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
