// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = process.env.CYPRESSBOUND_PGLITE_DIR || path.join(root, ".pglite-e2e");

await rm(dataDir, { recursive: true, force: true });

const seed = spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "e2e/seed-owner.ts"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    CYPRESSBOUND_PGLITE_DIR: dataDir,
    NODE_ENV: "development",
  },
});
const seedCode = await new Promise((resolve) => seed.on("exit", resolve));
if (seedCode !== 0) process.exit(seedCode ?? 1);

const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--port", "43124"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    CYPRESSBOUND_PGLITE_DIR: dataDir,
    CYPRESSBOUND_E2E: "1",
    CYPRESSBOUND_SINGLE_STORE_PILOT: "off",
    ENTITY1_INTAKE_EXEC_URL: "disabled",
    NODE_ENV: "production",
  },
});
server.on("exit", (code) => process.exit(code ?? 1));
