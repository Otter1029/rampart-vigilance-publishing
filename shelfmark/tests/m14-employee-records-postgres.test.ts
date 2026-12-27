// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";

describe("employee records postgres row security", () => {
  it("forces row level security on employee records in Postgres", async () => {
    await ensureStoreReady();
    const forced = await sqlOne<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname = 'employee_records'`,
    );
    expect(forced).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    const policies = await sql<{ polname: string }>(
      `select pol.polname
         from pg_policy pol
         join pg_class c on c.oid = pol.polrelid
        where c.relname = 'employee_records'`,
    );
    expect(policies.some((row) => row.polname === "employee_records_manager")).toBe(true);
  });
});
