// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import {
  ensureOwnerStaffAccount,
  hashPassword,
  inviteStaff,
  OWNER_LOGIN_EMAIL,
} from "../src/lib/staff-auth";
import { insertGatedMembership } from "../src/lib/membership-gate";
import { recordSquareSale, SQUARE_USD_ONLY } from "../src/lib/square-sales";
import { signCloverPayload, verifyCloverSignature } from "../src/lib/payments/clover-adapter";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { seedStoreBranding } from "../src/lib/branding";

const STORE = "the-printed-page-ingram";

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

async function restoreDevOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return flagship;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
  return flagship;
}

async function signInOwner() {
  const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword("printed-page-owner")]);
  const { POST } = await import("../src/app/api/auth/sign-in/route");
  const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
  }));
  expect(signed.status, await signed.clone().text()).toBe(200);
  return cookieFrom(signed);
}

describe("sign-in pass 5 closure", () => {
  afterEach(async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "off";
    delete process.env.CURSOR_APP_ID;
    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    await resetPersistedRateLimits();
  });

  it("routes every production membership insert through the locked gate", async () => {
    const root = path.resolve("src");
    const files: string[] = [];
    async function walk(dir: string) {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(next);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(next);
      }
    }
    await walk(root);
    const hits: string[] = [];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (/insert into store_memberships/i.test(source)) hits.push(file);
    }
    expect(hits).toEqual([]);
    const billing = await readFile("src/app/api/v1/staff/billing/route.ts", "utf8");
    const provision = await readFile("src/lib/tenant-provision.ts", "utf8");
    const claim = await readFile("migrations/037_membership_lock_and_grants.sql", "utf8");
    expect(billing).toContain("insertGatedMembership");
    expect(provision).toContain("staff_insert_store_membership");
    expect(provision).toContain("lockMembershipEmail");
    expect(claim).toContain("staff_lock_email");
    expect(claim).toContain("staff_insert_store_membership");
  });

  it("refuses a second-store seat while the pilot is on and does not cancel the first store link", async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "on";
    const flagship = await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('pass5-seat-b', 'pass5-seat-b', 'pass5-seat-b', '2 Main Street')
       returning id`,
    );
    await sql(`insert into store_settings (store_id) values ($1)`, [storeB!.id]);
    await seedStoreBranding(storeB!.id, "pass5-seat-b", "2 Main Street");
    const invited = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: "pass5-seat@example.com",
      displayName: "Seat Clerk",
      role: "CLERK",
    });
    expect(invited instanceof Response).toBe(false);
    const account = await sqlOne<{ user_sub: string; id: string }>(
      `select id, user_sub from staff_accounts where email = 'pass5-seat@example.com'`,
    );
    const inserted = await insertGatedMembership({
      userSub: account!.user_sub,
      storeId: storeB!.id,
      role: "CLERK",
      displayName: "Seat Clerk",
    });
    expect(inserted).toBe("pilot_blocked");
    const seats = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where user_sub = $1`,
      [account!.user_sub],
    );
    expect(seats?.n).toBe("1");
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
  });

  it("lets the owner read pilot diagnostics and hides them from everyone else", async () => {
    await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { GET } = await import("../src/app/api/staff/pilot-diagnostics/route");
    const signedOut = await GET(new Request(`http://127.0.0.1:43123/api/staff/pilot-diagnostics?store=${STORE}`));
    expect(signedOut.status).toBe(401);

    const ownerCookie = await signInOwner();
    const owner = await GET(new Request(`http://127.0.0.1:43123/api/staff/pilot-diagnostics?store=${STORE}`, {
      headers: headers({ cookie: ownerCookie }),
    }));
    expect(owner.status, await owner.clone().text()).toBe(200);
    const body = await owner.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "activeStoreCount",
      "commitSha",
      "multiStorePendingTokenCount",
      "singleStorePilotEnabled",
      "timestamp",
    ]);
    expect(typeof body.commitSha).toBe("string");
    expect(typeof body.timestamp).toBe("string");
    expect(typeof body.singleStorePilotEnabled).toBe("boolean");
    expect(typeof body.activeStoreCount).toBe("number");
    expect(typeof body.multiStorePendingTokenCount).toBe("number");
    expect(JSON.stringify(body)).not.toMatch(/@|password|reset-password/i);

    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('pass5-clerk@example.com', 'staff:pass5-clerk', 'Pass Clerk', 'ACTIVE', $1, now())`,
      [await hashPassword("pass5-clerk-password")],
    );
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:pass5-clerk', $1, 'CLERK', 'Pass Clerk', 'ACTIVE')`,
      [flagship!.id],
    );
    const { POST } = await import("../src/app/api/auth/sign-in/route");
    const clerkSigned = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "pass5-clerk@example.com", password: "pass5-clerk-password" }),
    }));
    expect(clerkSigned.status).toBe(200);
    const clerk = await GET(new Request(`http://127.0.0.1:43123/api/staff/pilot-diagnostics?store=${STORE}`, {
      headers: headers({ cookie: cookieFrom(clerkSigned) }),
    }));
    expect(clerk.status).toBe(403);

    await sql(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('pass5-other-store', 'Other Store', 'Other Store', '2 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name`,
    );
    const other = await sqlOne<{ id: string }>(`select id from stores where slug = 'pass5-other-store'`);
    await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [other!.id]);
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('pass5-other-owner@example.com', 'staff:pass5-other-owner', 'Other Owner', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE'`,
      [await hashPassword("pass5-other-owner-1")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:pass5-other-owner', $1, 'OWNER', 'Other Owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );
    const otherSigned = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "pass5-other-owner@example.com", password: "pass5-other-owner-1" }),
    }));
    expect(otherSigned.status).toBe(200);
    const otherOwner = await GET(new Request("http://127.0.0.1:43123/api/staff/pilot-diagnostics?store=pass5-other-store", {
      headers: headers({ cookie: cookieFrom(otherSigned) }),
    }));
    expect(otherOwner.status).toBe(403);
  });

  it("rejects a Square sale that is not in US dollars", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await expect(recordSquareSale(flagship!.id, {
      data: {
        object: {
          payment: {
            id: "pay-cad-pass5",
            status: "COMPLETED",
            amount_money: { amount: 1200, currency: "CAD" },
          },
        },
      },
    })).rejects.toThrow(SQUARE_USD_ONLY);
    const saved = await sqlOne<{ n: string }>(
      `select count(*)::text as n from payment_transactions where provider_payment_id = 'pay-cad-pass5'`,
    );
    expect(saved?.n).toBe("0");
  });

  it("accepts the Clover REST Pay hex signature because that header has no timestamp", async () => {
    const body = "{\"id\":\"evt_legacy\"}";
    const hex = signCloverPayload("clover-secret", body);
    expect(verifyCloverSignature("clover-secret", body, hex)).toBe(true);
    const source = await readFile("src/lib/payments/clover-adapter.ts", "utf8");
    expect(source).toContain("The header has no timestamp field");
    expect(source).toContain("replay window cannot be required here");
  });

  it("grants Square quarantine functions only to the app role", async () => {
    await ensureStoreReady();
    const quarantine = await sqlOne<{ allowed: boolean }>(
      `select has_function_privilege('authenticated', 'app_private.quarantine_square_webhook(text,text,text,text,jsonb)', 'execute') as allowed`,
    );
    const flagged = await sqlOne<{ allowed: boolean }>(
      `select has_function_privilege('authenticated', 'app_private.square_webhook_quarantined(text)', 'execute') as allowed`,
    );
    const appQuarantine = await sqlOne<{ allowed: boolean }>(
      `select has_function_privilege('cypressbound_app', 'app_private.quarantine_square_webhook(text,text,text,text,jsonb)', 'execute') as allowed`,
    );
    expect(quarantine?.allowed).toBe(false);
    expect(flagged?.allowed).toBe(false);
    expect(appQuarantine?.allowed).toBe(true);
  });
});
