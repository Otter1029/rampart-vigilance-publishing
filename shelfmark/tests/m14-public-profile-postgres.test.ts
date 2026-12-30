// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { spawn } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";
import { seedStoreBranding } from "../src/lib/branding";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const ROOT = path.resolve(__dirname, "..");
const ROLE_PASSWORD = "cypressbound-app-public-profile";

function restrictedUrl(url: string): string {
  const parsed = new URL(url);
  parsed.username = "cypressbound_app";
  parsed.password = ROLE_PASSWORD;
  return parsed.toString();
}

async function runRestrictedCheck(closedSlug: string): Promise<void> {
  const child = spawn(process.execPath, [path.join(ROOT, "node_modules/vitest/vitest.mjs"), "run", "--no-file-parallelism", "tests/m14-public-profile-restricted.test.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: restrictedUrl(databaseUrl),
      CYPRESSBOUND_RESTRICTED_PROFILE: "1",
      PUBLIC_PROFILE_OPEN_SLUG: "the-printed-page-ingram",
      PUBLIC_PROFILE_CLOSED_SLUG: closedSlug,
      CYPRESSBOUND_SINGLE_STORE_PILOT: "off",
      FORCE_COLOR: "0",
      NO_COLOR: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
  });
  const code = await new Promise<number>((resolve) => child.on("exit", (value) => resolve(value ?? 1)));
  const plain = output.replace(/\u001b\[[0-9;]*m/g, "");
  expect(code, plain).toBe(0);
  expect(plain).toMatch(/Tests\s+1 passed/);
}

describe.skipIf(!databaseUrl)("signed-out public store pages under cypressbound_app", () => {
  it("returns public open-store pages and hides closed stores when the app role has no tenant context", async () => {
    await ensureStoreReady();
    const role = await sqlOne<{ rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }>(
      `select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'cypressbound_app'`,
    );
    expect(role).toMatchObject({ rolsuper: false, rolbypassrls: false });

    const closedSlug = `closed-public-${Date.now()}`;
    const closed = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address, closed_at)
       values ($1, 'Closed Public Books', 'Closed Public Books', '9 Closed Street', now())
       returning id`,
      [closedSlug],
    );
    await seedStoreBranding(closed!.id, "Closed Public Books", "9 Closed Street");
    await sql(
      `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
       values ($1, 'WEBSITE', 'Website', 'https://example.com/closed-books', true, true, 1)`,
      [closed!.id],
    );

    const admin = new pg.Client({ connectionString: databaseUrl });
    await admin.connect();
    try {
      await admin.query(`alter role cypressbound_app login password '${ROLE_PASSWORD}' nosuperuser nobypassrls`);
      const databaseName = admin.database;
      if (!databaseName) throw new Error("Postgres database name is missing.");
      await admin.query(`grant connect on database "${databaseName.replace(/"/g, '""')}" to cypressbound_app`);
      await runRestrictedCheck(closedSlug);
    } finally {
      await admin.query(`alter role cypressbound_app nologin`).catch(() => undefined);
      await admin.end();
      await sql(`delete from stores where id = $1`, [closed!.id]).catch(() => undefined);
    }
  });
});
