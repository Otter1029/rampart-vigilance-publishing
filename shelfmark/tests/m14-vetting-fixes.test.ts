// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import StoreAboutPage from "../src/app/s/[storeSlug]/about/page";
import { signAccessToken } from "../src/lib/api-auth";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";
import { hashPassword } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";

const ROOT = path.resolve(__dirname, "..");

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.find((value) => value.startsWith("cypressbound_staff="))?.split(";")[0] ?? "";
}

describe("vetting fixes", () => {
  afterEach(() => {
    clearTenantContext();
  });

  it("rejects staff access and hides the public about page after the store closes", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const slug = `closed-vetting-${randomUUID().slice(0, 8)}`;
    const store = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ($1, 'Closed Vetting Books', 'Closed Vetting Books', '9 Closed Street')
       returning id`,
      [slug],
    );
    const ownerSub = `user:close-owner-${randomUUID().slice(0, 8)}`;
    const clerkSub = `staff:close-clerk-${randomUUID().slice(0, 8)}`;
    const clerkEmail = `${clerkSub.replace(":", "-")}@example.com`;
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ($1, $2, 'OWNER', 'Close Owner', 'ACTIVE')`,
      [ownerSub, store!.id],
    );
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ($1, $2, 'Close Clerk', 'ACTIVE', $3, now())`,
      [clerkEmail, clerkSub, await hashPassword("close-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ($1, $2, 'CLERK', 'Close Clerk', 'ACTIVE')`,
      [clerkSub, store!.id],
    );

    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: clerkEmail, password: "close-clerk-password" }),
    }));
    expect(signed.status, await signed.clone().text()).toBe(200);
    const clerkCookie = cookieFrom(signed);

    const ownerToken = await signAccessToken(ownerSub, "sid-close-owner");
    const { POST: closeStore } = await import("../src/app/api/v1/account/store-closure/route");
    const closed = await closeStore(new Request("http://127.0.0.1:43123/api/v1/account/store-closure", {
      method: "POST",
      headers: headers({
        authorization: `Bearer ${ownerToken}`,
        "x-store-id": store!.id,
      }),
      body: JSON.stringify({ confirm: true }),
    }));
    expect(closed.status, await closed.clone().text()).toBe(200);

    const { GET: staffBoot } = await import("../src/app/api/staff/route");
    const rejected = await staffBoot(new Request(`http://127.0.0.1:43123/api/staff?store=${slug}`, {
      headers: headers({ cookie: clerkCookie }),
    }));
    expect([401, 403]).toContain(rejected.status);

    await expect(StoreAboutPage({ params: Promise.resolve({ storeSlug: slug }) })).rejects.toThrow();

    const { GET: publicProfile } = await import("../src/app/api/public/[storeSlug]/profile/route");
    const profile = await publicProfile(new Request(`http://127.0.0.1:43123/api/public/${slug}/profile`), {
      params: Promise.resolve({ storeSlug: slug }),
    });
    expect(profile.status).toBe(404);

    await sql(`delete from store_closure_requests where store_id = $1`, [store!.id]);
    await sql(`delete from stores where id = $1`, [store!.id]);
  });

  it("keeps employee records tied to the same store and forces row security", async () => {
    await ensureStoreReady();
    const migration = await readFile(path.join(ROOT, "migrations/044_employee_records_composite_fk_and_rls.sql"), "utf8");
    expect(migration).toContain("FOREIGN KEY (membership_id, store_id)");
    expect(migration).toContain("app_private.is_store_member(store_id)");
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");

    const fk = await sqlOne<{ def: string }>(
      `select pg_get_constraintdef(oid) as def
         from pg_constraint
        where conname = 'employee_records_membership_store_fkey'`,
    );
    expect(fk?.def).toContain("FOREIGN KEY (membership_id, store_id)");
    expect(fk?.def).toContain("store_memberships(id, store_id)");

    const policies = await sql<{ policyname: string; qual: string }>(
      `select policyname, qual from pg_policies where tablename = 'store_memberships'`,
    );
    expect(policies.length).toBeGreaterThan(0);
    expect(policies.every((row) => row.qual.includes("is_store_member"))).toBe(true);

    const forced = await sql<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind = 'r'
          and c.relname <> 'schema_migrations'`,
    );
    expect(forced.length).toBeGreaterThan(10);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);
  });

  it("does not fall back to the first store on customer routes", async () => {
    const password = await readFile(path.join(ROOT, "src/app/api/v1/customer/auth/password/route.ts"), "utf8");
    const me = await readFile(path.join(ROOT, "src/app/api/v1/customer/me/route.ts"), "utf8");
    const picks = await readFile(path.join(ROOT, "src/app/api/v1/customer/picks/route.ts"), "utf8");
    const unsubscribe = await readFile(path.join(ROOT, "src/app/api/v1/customer/newsletter/unsubscribe/route.ts"), "utf8");
    for (const source of [password, me, picks, unsubscribe]) {
      expect(source).not.toContain("the-printed-page-ingram");
      expect(source).not.toContain("The Printed Page");
      expect(source).not.toContain("610 Highway 39");
      expect(source).not.toContain("theprintedpage-ingram.com");
    }
  });
});
