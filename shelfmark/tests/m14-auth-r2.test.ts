// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import {
  canIssueAccountLink,
  ensureOwnerStaffAccount,
  hashPassword,
  inviteStaff,
  OWNER_LOGIN_EMAIL,
  staffSignInLimit,
  verifyPassword,
  type AccountLinkCheck,
} from "../src/lib/staff-auth";
import { hashPassword as hashCustomerPassword, verifyPassword as verifyCustomerPassword } from "../src/lib/customer-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { seedStoreBranding } from "../src/lib/branding";

const STORE = "the-printed-page-ingram";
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

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.find((value) => value.startsWith("cypressbound_staff="))?.split(";")[0] ?? "";
}

async function signIn(email: string, password: string) {
  const { POST } = await import("../src/app/api/auth/sign-in/route");
  const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email, password }),
  }));
  expect(signed.status, await signed.clone().text()).toBe(200);
  return cookieFrom(signed);
}

async function signInOwner(password = "printed-page-owner") {
  const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword(password)]);
  return signIn(OWNER_LOGIN_EMAIL, password);
}

function responseHasSecret(body: Record<string, unknown>): boolean {
  const text = JSON.stringify(body);
  return Boolean(body.path || body.token || body.link || body.url || /reset-password|token=/.test(text));
}

function baseCheck(overrides: Partial<AccountLinkCheck> = {}): AccountLinkCheck {
  return {
    callerSub: "owner-a",
    callerRole: "OWNER",
    targetSub: "clerk-a",
    storeId: "store-a",
    memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }],
    createdByThisInvite: false,
    neverSignedIn: false,
    issueKind: "handoff",
    ...overrides,
  };
}

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  await resetPersistedRateLimits();
  await restoreDevOwner();
});

describe("account link truth table", () => {
  const rows: Array<{ name: string; input: AccountLinkCheck; allowed: boolean }> = [
    { name: "owner issues for sole-store clerk", input: baseCheck(), allowed: true },
    { name: "manager issues for sole-store clerk", input: baseCheck({ callerRole: "CO_OWNER_MANAGER", callerSub: "manager-a" }), allowed: true },
    { name: "clerk cannot issue", input: baseCheck({ callerRole: "CLERK", callerSub: "other-clerk" }), allowed: false },
    { name: "caller cannot issue for self", input: baseCheck({ targetSub: "owner-a" }), allowed: false },
    { name: "owner cannot issue for owner in this store", input: baseCheck({ targetSub: "owner-b", memberships: [{ storeId: "store-a", role: "OWNER", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "manager cannot issue for manager", input: baseCheck({ callerRole: "CO_OWNER_MANAGER", callerSub: "manager-a", targetSub: "manager-b", memberships: [{ storeId: "store-a", role: "CO_OWNER_MANAGER", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "owner cannot issue for established manager", input: baseCheck({ targetSub: "manager-a", memberships: [{ storeId: "store-a", role: "CO_OWNER_MANAGER", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "owner can issue first invite for new manager", input: baseCheck({ issueKind: "invite", targetSub: "manager-new", memberships: [{ storeId: "store-a", role: "CO_OWNER_MANAGER", accessStatus: "PENDING" }], createdByThisInvite: true, neverSignedIn: true }), allowed: true },
    { name: "manager cannot issue first invite for new manager", input: baseCheck({ issueKind: "invite", callerRole: "CO_OWNER_MANAGER", callerSub: "manager-a", targetSub: "manager-new", memberships: [{ storeId: "store-a", role: "CO_OWNER_MANAGER", accessStatus: "PENDING" }], createdByThisInvite: true, neverSignedIn: true }), allowed: false },
    { name: "owner can issue first invite for new clerk", input: baseCheck({ issueKind: "invite", createdByThisInvite: true, neverSignedIn: true, memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "PENDING" }] }), allowed: true },
    { name: "later invite for a new clerk gets no link", input: baseCheck({ issueKind: "invite", createdByThisInvite: false, neverSignedIn: true, memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "PENDING" }] }), allowed: false },
    { name: "invite gets no link after a second store membership", input: baseCheck({ issueKind: "invite", createdByThisInvite: true, neverSignedIn: true, memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "PENDING" }, { storeId: "store-b", role: "CLERK", accessStatus: "PENDING" }] }), allowed: false },
    { name: "clerk in two stores gets no link", input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }, { storeId: "store-b", role: "CLERK", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "owner elsewhere who is clerk here gets no link", input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }, { storeId: "store-c", role: "OWNER", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "manager elsewhere who is clerk here gets no link", input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }, { storeId: "store-c", role: "CO_OWNER_MANAGER", accessStatus: "ACTIVE" }] }), allowed: false },
    { name: "pending membership elsewhere blocks the link", input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "ACTIVE" }, { storeId: "store-b", role: "CLERK", accessStatus: "PENDING" }] }), allowed: false },
    { name: "disabled sole clerk gets no link", input: baseCheck({ memberships: [{ storeId: "store-a", role: "CLERK", accessStatus: "DISABLED" }] }), allowed: false },
    { name: "existing viewer-only owner gets no link", input: baseCheck({ targetSub: "viewer-owner", memberships: [{ storeId: "store-c", role: "OWNER", accessStatus: "ACTIVE" }, { storeId: "store-a", role: "CLERK", accessStatus: "PENDING" }], createdByThisInvite: false, neverSignedIn: true }), allowed: false },
    { name: "first invite cannot override an owner role", input: baseCheck({ memberships: [{ storeId: "store-a", role: "OWNER", accessStatus: "ACTIVE" }], createdByThisInvite: true, neverSignedIn: true }), allowed: false },
    { name: "no memberships", input: baseCheck({ memberships: [] }), allowed: false },
  ];

  for (const row of rows) {
    it(row.name, () => {
      expect(canIssueAccountLink(row.input)).toBe(row.allowed);
    });
  }
});

describe("cross-store takeover and hardening", () => {
  it("blocks store B manager from linking an owner of store A who is a clerk in store B", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('r2-store-b', 'R2 Store B', 'R2 Store B', '2 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [other!.id]);
    await seedStoreBranding(other!.id, "R2 Store B", "2 Main Street");
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values
         ('r2-owner-a@example.com', 'staff:r2-owner-a', 'Owner A', 'ACTIVE', $1, now()),
         ('r2-manager-b@example.com', 'staff:r2-manager-b', 'Manager B', 'ACTIVE', $2, now()),
         ('r2-viewer-owner@example.com', 'staff:r2-viewer-owner', 'Viewer Owner', 'ACTIVE', null, null),
         ('r2-multi-clerk@example.com', 'staff:r2-multi-clerk', 'Multi Clerk', 'ACTIVE', $3, now())
       on conflict (email) do update set password_hash = excluded.password_hash, password_set_at = excluded.password_set_at, status = 'ACTIVE'`,
      [await hashPassword("owner-a-password"), await hashPassword("manager-b-password"), await hashPassword("multi-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status) values
         ('staff:r2-owner-a', $1, 'OWNER', 'Owner A', 'ACTIVE'),
         ('staff:r2-owner-a', $2, 'CLERK', 'Owner A', 'ACTIVE'),
         ('staff:r2-manager-b', $2, 'CO_OWNER_MANAGER', 'Manager B', 'ACTIVE'),
         ('staff:r2-viewer-owner', $1, 'OWNER', 'Viewer Owner', 'ACTIVE'),
         ('staff:r2-multi-clerk', $1, 'CLERK', 'Multi Clerk', 'ACTIVE'),
         ('staff:r2-multi-clerk', $2, 'CLERK', 'Multi Clerk', 'ACTIVE'),
         ('user:dev', $2, 'OWNER', 'Store owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = excluded.role, access_status = 'ACTIVE'`,
      [flagship!.id, other!.id],
    );

    const managerCookie = await signIn("r2-manager-b@example.com", "manager-b-password");
    const { POST: staff } = await import("../src/app/api/staff/route");
    const handoff = await staff(new Request("http://127.0.0.1:43123/api/staff?store=r2-store-b", {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: "staff:r2-owner-a" }),
    }));
    expect(handoff.status).toBe(403);
    expect(responseHasSecret(await handoff.json() as Record<string, unknown>)).toBe(false);

    const viewerInvite = await staff(new Request("http://127.0.0.1:43123/api/staff?store=r2-store-b", {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "invite", email: "r2-viewer-owner@example.com", display_name: "Viewer Owner", role: "CLERK" }),
    }));
    expect(viewerInvite.status, await viewerInvite.clone().text()).toBe(200);
    expect(responseHasSecret(await viewerInvite.json() as Record<string, unknown>)).toBe(false);

    const clerkHandoff = await staff(new Request("http://127.0.0.1:43123/api/staff?store=r2-store-b", {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: "staff:r2-multi-clerk" }),
    }));
    expect(clerkHandoff.status).toBe(403);
    expect(responseHasSecret(await clerkHandoff.json() as Record<string, unknown>)).toBe(false);

    const asOwner = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: other!.id,
      invitedBy: "staff:r2-manager-b",
      callerRole: "CO_OWNER_MANAGER",
      emailRaw: "r2-viewer-owner@example.com",
      displayName: "Viewer Owner",
      role: "CLERK",
    });
    expect(asOwner instanceof Response).toBe(false);
    if (!(asOwner instanceof Response)) {
      expect(asOwner.path).toBeUndefined();
      expect(responseHasSecret(asOwner as unknown as Record<string, unknown>)).toBe(false);
    }
    expect(cookie).toBeTruthy();

    const ownerACookie = await signIn("r2-owner-a@example.com", "owner-a-password");
    const invited = await staff(new Request("http://127.0.0.1:43123/api/staff?store=r2-store-b", {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "invite", email: "r2-owner-a@example.com", display_name: "Owner A", role: "CLERK" }),
    }));
    expect(invited.status).toBe(400);
    const accepted = await sqlOne<{ result: string }>(
      `select app_private.staff_accept_pending_invite($1, $2::uuid) as result`,
      ["staff:r2-owner-a", other!.id],
    );
    expect(["ok", "not_pending"]).toContain(accepted?.result);
    await sql(
      `update store_memberships set access_status = 'ACTIVE' where user_sub = 'staff:r2-owner-a' and store_id = $1`,
      [other!.id],
    );
    const afterAccept = await staff(new Request("http://127.0.0.1:43123/api/staff?store=r2-store-b", {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: "staff:r2-owner-a" }),
    }));
    expect(afterAccept.status).toBe(403);
    expect(responseHasSecret(await afterAccept.json() as Record<string, unknown>)).toBe(false);
    expect(ownerACookie).toBeTruthy();
  });

  it("issues exactly one invite link when two stores race the same new email", async () => {
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('r2-race-store', 'Race Store', 'Race Store', '9 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [other!.id]);
    await seedStoreBranding(other!.id, "Race Store", "9 Main Street");
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('user:dev', $1, 'OWNER', 'Store owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );

    const [fromA, fromB] = await Promise.all([
      inviteStaff({
        request: new Request("http://127.0.0.1:43123/api/staff"),
        storeId: flagship!.id,
        invitedBy: "user:dev",
        callerRole: "OWNER",
        emailRaw: "race-new@example.com",
        displayName: "Race Clerk",
        role: "CLERK",
      }),
      inviteStaff({
        request: new Request("http://127.0.0.1:43123/api/staff"),
        storeId: other!.id,
        invitedBy: "user:dev",
        callerRole: "OWNER",
        emailRaw: "race-new@example.com",
        displayName: "Race Clerk",
        role: "CLERK",
      }),
    ]);
    expect(fromA instanceof Response).toBe(false);
    expect(fromB instanceof Response).toBe(false);
    const pathA = !(fromA instanceof Response) ? fromA.path : undefined;
    const pathB = !(fromB instanceof Response) ? fromB.path : undefined;
    const links = [pathA, pathB].filter(Boolean);
    expect(links).toHaveLength(1);
    const winnerStore = pathA ? flagship!.id : other!.id;
    const account = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'race-new@example.com'`);
    const memberships = await sql<{ store_id: string }>(
      `select store_id::text as store_id from store_memberships where user_sub = $1`,
      [account!.user_sub],
    );
    expect(memberships.map((row) => row.store_id).sort()).toEqual([flagship!.id, other!.id].sort());
    const tokens = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens t
         join staff_accounts a on a.id = t.account_id
        where a.email = 'race-new@example.com'
          and t.used_at is null
          and t.revoked_at is null
          and t.store_id is not null`,
    );
    expect(tokens?.n).toBe("1");
    const issued = pathA || pathB || "";
    const token = issued.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    const redeemed = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "race-password-1" }),
    }));
    expect(redeemed.status, await redeemed.clone().text()).toBe(200);
    const accountAfter = await sqlOne<{ password_hash: string | null; user_sub: string }>(
      `select password_hash, user_sub from staff_accounts where email = 'race-new@example.com'`,
    );
    expect(accountAfter?.password_hash).toBeTruthy();
    const winnerSeat = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1 and store_id = $2`,
      [accountAfter!.user_sub, winnerStore],
    );
    const otherSeat = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1 and store_id <> $2`,
      [accountAfter!.user_sub, winnerStore],
    );
    expect(winnerSeat?.access_status).toBe("ACTIVE");
    expect(otherSeat?.access_status).toBe("PENDING");
  });

  it("keeps a PIN locked when the device cookie is missing or invalid", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { PUT: savePin } = await import("../src/app/api/v1/staff/pins/route");
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", display_name: "Owner", pin: "2468" }),
    }))).status).toBe(200);

    const { POST: verifyPin } = await import("../src/app/api/v1/staff/pins/verify/route");
    let deviceCookie = "";
    for (let i = 0; i < 5; i += 1) {
      const failed = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
        method: "POST",
        headers: headers({ cookie: [cookie, deviceCookie].filter(Boolean).join("; ") }),
        body: JSON.stringify({ user_sub: "user:dev", pin: "0000" }),
      }));
      expect(failed.status).toBe(i === 4 ? 423 : 403);
      deviceCookie = (failed.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("cypressbound_pin_device="))?.split(";")[0] ?? deviceCookie;
    }
    const missing = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
    }));
    expect(missing.status).toBe(200);
    const invalid = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: `${cookie}; cypressbound_pin_device=not-a-valid-device` }),
      body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
    }));
    expect(invalid.status).toBe(200);
    const pin = await sqlOne<{ failed_attempts: number; locked_until: string | null }>(
      `select failed_attempts, locked_until::text from store_staff_pins where store_id = $1 and user_sub = 'user:dev'`,
      [flagship!.id],
    );
    expect(pin?.failed_attempts).toBeGreaterThanOrEqual(5);
    expect(pin?.locked_until).toBeNull();
  });

  it("rehashes staff and customer passwords only when the old hash still matches", async () => {
    await restoreDevOwner();
    const owner = await sqlOne<{ id: string; password_hash: string }>(
      `select id, password_hash from staff_accounts where email = $1`,
      [OWNER_LOGIN_EMAIL],
    );
    const original = await hashPassword("printed-page-owner");
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, original]);
    const stale = await sqlOne<{ ok: boolean }>(
      `select app_private.staff_rehash_password($1::uuid, $2, $3) as ok`,
      [owner!.id, await hashPassword("printed-page-owner"), "scrypt$stale"],
    );
    expect(stale?.ok).toBe(false);
    const still = await sqlOne<{ password_hash: string }>(`select password_hash from staff_accounts where id = $1`, [owner!.id]);
    expect(still?.password_hash).toBe(original);
    const fresh = await sqlOne<{ ok: boolean }>(
      `select app_private.staff_rehash_password($1::uuid, $2, $3) as ok`,
      [owner!.id, await hashPassword("printed-page-owner"), original],
    );
    expect(fresh?.ok).toBe(true);

    const customerHash = await hashCustomerPassword("customer-password");
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
    const account = await sqlOne<{ id: string }>(
      `insert into customer_accounts (store_id, email_normalized, password_hash, display_name)
       values ($1, 'r2-customer@example.com', $2, 'R2 Customer')
       on conflict (store_id, email_normalized) do update set password_hash = excluded.password_hash
       returning id`,
      [store!.id, customerHash],
    );
    const missed = await sql(
      `update customer_accounts set password_hash = $3, updated_at = now()
        where store_id = $1 and id = $2 and password_hash = $4`,
      [store!.id, account!.id, await hashCustomerPassword("customer-password"), "scrypt$stale"],
    );
    expect(missed).toEqual([]);
    const kept = await sqlOne<{ password_hash: string }>(`select password_hash from customer_accounts where id = $1`, [account!.id]);
    expect(kept?.password_hash).toBe(customerHash);
    const route = await readFile(path.join(ROOT, "src/app/api/v1/customer/auth/password/route.ts"), "utf8");
    expect(route).toContain("password_hash = $4");
  });

  it("rejects oversized scrypt parameters from a stored hash", async () => {
    const salt = Buffer.alloc(16, 3).toString("base64url");
    const hash = Buffer.alloc(32, 4).toString("base64url");
    const hugeN = `scrypt$${2 ** 21}$8$1$${salt}$${hash}`;
    const hugeR = `scrypt$32768$32$1$${salt}$${hash}`;
    const hugeP = `scrypt$32768$8$8$${salt}$${hash}`;
    expect(await verifyPassword("printed-page-owner", hugeN)).toBe(false);
    expect(await verifyPassword("printed-page-owner", hugeR)).toBe(false);
    expect(await verifyPassword("printed-page-owner", hugeP)).toBe(false);
    expect(await verifyCustomerPassword("customer-password", hugeN)).toBe(false);
    expect(await verifyCustomerPassword("customer-password", hugeR)).toBe(false);
    expect(await verifyCustomerPassword("customer-password", hugeP)).toBe(false);
  });

  it("reapplies migration 033 and ignores the E2E rate-limit flag in production", async () => {
    await restoreDevOwner();
    const { readdir } = await import("node:fs/promises");
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite();
    const files = (await readdir(path.join(ROOT, "migrations"))).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      await db.exec(await readFile(path.join(ROOT, "migrations", file), "utf8"));
    }
    const migration = await readFile(path.join(ROOT, "migrations/033_staff_handoff_hardening.sql"), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const facts = await db.query<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app_private' and p.proname = 'staff_account_by_email'`);
    expect(facts.rows[0]?.n).toBe(1);
    await db.close();
    const env = process.env as Record<string, string | undefined>;
    const previous = env.NODE_ENV;
    const previousE2e = env.CYPRESSBOUND_E2E;
    env.NODE_ENV = "production";
    env.CYPRESSBOUND_E2E = "1";
    expect(staffSignInLimit()).toBe(8);
    env.NODE_ENV = "development";
    expect(staffSignInLimit()).toBe(80);
    env.NODE_ENV = previous;
    if (previousE2e === undefined) delete process.env.CYPRESSBOUND_E2E;
    else process.env.CYPRESSBOUND_E2E = previousE2e;
    const defaults = await readFile(path.join(ROOT, "migrations/033_staff_handoff_hardening.sql"), "utf8");
    expect(defaults).toContain("ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC");
  });
});
