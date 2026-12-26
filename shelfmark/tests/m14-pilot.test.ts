// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import {
  acceptPendingStaffInvite,
  ensureOwnerStaffAccount,
  hashPassword,
  inviteStaff,
  OWNER_LOGIN_EMAIL,
} from "../src/lib/staff-auth";
import { PILOT_NO_SIGNUPS, PILOT_OTHER_STORE, singleStorePilotOn } from "../src/lib/pilot";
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

function setPilot(value: string | undefined) {
  if (value === undefined) delete (process.env as Record<string, string | undefined>).CYPRESSBOUND_SINGLE_STORE_PILOT;
  else process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = value;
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

async function makeStore(slug: string, ownerEmail: string, ownerSub: string, password: string) {
  const store = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ($1, $2, $2, '2 Main Street')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
    [slug, slug],
  );
  await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [store!.id]);
  await seedStoreBranding(store!.id, slug, "2 Main Street");
  await sql(
    `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
     values ($1, $2, $3, 'ACTIVE', $4, now())
     on conflict (email) do update set user_sub = excluded.user_sub, password_hash = excluded.password_hash, password_set_at = now(), status = 'ACTIVE'`,
    [ownerEmail, ownerSub, slug, await hashPassword(password)],
  );
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ($1, $2, 'OWNER', $3, 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [ownerSub, store!.id, slug],
  );
  return store!;
}

function responseHasSecret(body: Record<string, unknown>): boolean {
  const text = JSON.stringify(body);
  return Boolean(body.path || body.token || body.link || body.url || /reset-password|token=/.test(text));
}

describe("single-store pilot safety net", () => {
  afterEach(async () => {
    setPilot("off");
    delete process.env.RESEND_API_KEY;
    delete process.env.CURSOR_APP_ID;
    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    await resetPersistedRateLimits();
  });

  it("stays on unless the flag is explicitly off", () => {
    setPilot(undefined);
    expect(singleStorePilotOn()).toBe(true);
    setPilot("on");
    expect(singleStorePilotOn()).toBe(true);
    setPilot("off");
    expect(singleStorePilotOn()).toBe(false);
  });

  it("blocks a cross-store invite, creates no membership, and leaves the original store link usable", async () => {
    setPilot("on");
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-store-b", "pilot-owner-b@example.com", "staff:pilot-owner-b", "store-b-owner-1");
    const email = "pilot-clerk@example.com";
    const fromA = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Pilot Clerk",
      role: "CLERK",
    });
    expect(fromA instanceof Response).toBe(false);
    const tokenA = !(fromA instanceof Response) ? fromA.path ?? "" : "";
    expect(tokenA).toContain("/reset-password?token=");

    const ownerB = await signIn("pilot-owner-b@example.com", "store-b-owner-1");
    const { POST: staff } = await import("../src/app/api/staff/route");
    const fromB = await staff(new Request("http://127.0.0.1:43123/api/staff?store=pilot-store-b", {
      method: "POST",
      headers: headers({ cookie: ownerB }),
      body: JSON.stringify({ action: "invite", email, display_name: "Pilot Clerk", role: "CLERK" }),
    }));
    expect(fromB.status, await fromB.clone().text()).toBe(409);
    const bodyB = await fromB.json() as Record<string, unknown>;
    expect(bodyB.error).toBe(PILOT_OTHER_STORE);
    expect(responseHasSecret(bodyB)).toBe(false);

    const account = await sqlOne<{ id: string; user_sub: string }>(
      `select id, user_sub from staff_accounts where email = $1`,
      [email],
    );
    const memberships = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where user_sub = $1`,
      [account!.user_sub],
    );
    expect(memberships?.n).toBe("1");
    const other = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where user_sub = $1 and store_id = $2`,
      [account!.user_sub, storeB.id],
    );
    expect(other?.n).toBe("0");
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
    const token = tokenA.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: redeem } = await import("../src/app/api/auth/reset-password/route");
    const saved = await redeem(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "pilot-clerk-password" }),
    }));
    expect(saved.status, await saved.clone().text()).toBe(200);
  });

  it("still lets a cross-store invite wait for acceptance when the pilot flag is off", async () => {
    setPilot("off");
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-store-off", "pilot-owner-off@example.com", "staff:pilot-owner-off", "store-off-owner-1");
    const email = "pilot-clerk-off@example.com";
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ($1, 'staff:pilot-clerk-off', 'Pilot Clerk Off', 'ACTIVE', $2, now())`,
      [email, await hashPassword("pilot-clerk-off-1")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:pilot-clerk-off', $1, 'CLERK', 'Pilot Clerk Off', 'ACTIVE')`,
      [flagship!.id],
    );
    const ownerB = await signIn("pilot-owner-off@example.com", "store-off-owner-1");
    const { POST: staff } = await import("../src/app/api/staff/route");
    const fromB = await staff(new Request("http://127.0.0.1:43123/api/staff?store=pilot-store-off", {
      method: "POST",
      headers: headers({ cookie: ownerB }),
      body: JSON.stringify({ action: "invite", email, display_name: "Pilot Clerk Off", role: "CLERK" }),
    }));
    expect(fromB.status, await fromB.clone().text()).toBe(200);
    const bodyB = await fromB.json() as Record<string, unknown>;
    expect(responseHasSecret(bodyB)).toBe(false);
    const pending = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = 'staff:pilot-clerk-off' and store_id = $1`,
      [storeB.id],
    );
    expect(pending?.access_status).toBe("PENDING");
  });

  it("refuses accepting a second store and cancels outstanding links", async () => {
    setPilot("off");
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-accept-b", "pilot-accept-b@example.com", "staff:pilot-accept-b", "store-accept-b-1");
    const email = "pilot-accept-clerk@example.com";
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ($1, 'staff:pilot-accept-clerk', 'Accept Clerk', 'ACTIVE', $2, now())`,
      [email, await hashPassword("pilot-accept-clerk-1")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:pilot-accept-clerk', $1, 'CLERK', 'Accept Clerk', 'ACTIVE')`,
      [flagship!.id],
    );
    const ownerB = await signIn("pilot-accept-b@example.com", "store-accept-b-1");
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request("http://127.0.0.1:43123/api/staff?store=pilot-accept-b", {
      method: "POST",
      headers: headers({ cookie: ownerB }),
      body: JSON.stringify({ action: "invite", email, display_name: "Accept Clerk", role: "CLERK" }),
    }));
    expect(invited.status).toBe(200);

    setPilot("on");
    const clerkCookie = await signIn(email, "pilot-accept-clerk-1");
    const { POST: pending } = await import("../src/app/api/staff/pending/route");
    const accepted = await pending(new Request("http://127.0.0.1:43123/api/staff/pending", {
      method: "POST",
      headers: headers({ cookie: clerkCookie }),
      body: JSON.stringify({ store_id: storeB.id }),
    }));
    expect(accepted.status, await accepted.clone().text()).toBe(409);
    expect((await accepted.json() as { error?: string }).error).toBe(PILOT_OTHER_STORE);
    const stillPending = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = 'staff:pilot-accept-clerk' and store_id = $1`,
      [storeB.id],
    );
    expect(stillPending?.access_status).toBe("PENDING");
    expect(await acceptPendingStaffInvite("staff:pilot-accept-clerk", storeB.id)).toBe("pilot_blocked");
  });

  it("turns off new-store sign-ups on the server", async () => {
    setPilot("on");
    await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const ownerCookie = await signInOwner();
    const before = await sqlOne<{ n: string }>(`select count(*)::text as n from stores`);
    const { POST: onboarding } = await import("../src/app/api/onboarding/route");
    const created = await onboarding(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: headers({ cookie: ownerCookie }),
      body: JSON.stringify({ display_name: "Pilot New Store", address: "9 Main Street" }),
    }));
    expect(created.status, await created.clone().text()).toBe(403);
    expect((await created.json() as { error?: string }).error).toBe(PILOT_NO_SIGNUPS);

    const { POST: stores } = await import("../src/app/api/stores/route");
    const added = await stores(new Request(`http://127.0.0.1:43123/api/stores?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: ownerCookie }),
      body: JSON.stringify({ display_name: "Pilot Added Store", address: "10 Main Street" }),
    }));
    expect(added.status, await added.clone().text()).toBe(403);
    expect((await added.json() as { error?: string }).error).toBe(PILOT_NO_SIGNUPS);
    const after = await sqlOne<{ n: string }>(`select count(*)::text as n from stores`);
    expect(after?.n).toBe(before?.n);
  });

  it("refuses handoff and reset when the account belongs to another store, and leaves existing links in place", async () => {
    setPilot("off");
    const flagship = await restoreDevOwner();
    const ownerCookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-link-b", "pilot-link-b@example.com", "staff:pilot-link-b", "store-link-b-1");
    const email = "pilot-link-clerk@example.com";
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ($1, 'staff:pilot-link-clerk', 'Link Clerk', 'ACTIVE', $2, now())`,
      [email, await hashPassword("pilot-link-clerk-1")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status) values
         ('staff:pilot-link-clerk', $1, 'CLERK', 'Link Clerk', 'ACTIVE'),
         ('staff:pilot-link-clerk', $2, 'CLERK', 'Link Clerk', 'ACTIVE')`,
      [flagship!.id, storeB.id],
    );
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [email]);
    await sql(
      `select app_private.staff_issue_token($1::uuid, 'RESET', $2, 1, $3::uuid)`,
      [account!.id, "pilot-other-store-token", storeB.id],
    );

    setPilot("on");
    const { POST: staff } = await import("../src/app/api/staff/route");
    const handoff = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: ownerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: "staff:pilot-link-clerk" }),
    }));
    expect(handoff.status, await handoff.clone().text()).toBe(403);
    const handoffBody = await handoff.json() as Record<string, unknown>;
    expect(handoffBody.error).toBe(PILOT_OTHER_STORE);
    expect(responseHasSecret(handoffBody)).toBe(false);

    process.env.RESEND_API_KEY = "pilot-test-mail";
    const { POST: forgot } = await import("../src/app/api/auth/forgot-password/route");
    const reset = await forgot(new Request("http://127.0.0.1:43123/api/auth/forgot-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email }),
    }));
    expect(reset.status).toBe(200);
    expect(responseHasSecret(await reset.json() as Record<string, unknown>)).toBe(false);
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
  });

  it("keeps the original store link when store B invites an existing account and the pilot is off", async () => {
    setPilot("off");
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-keep-link", "pilot-keep-owner@example.com", "staff:pilot-keep-owner", "store-keep-owner-1");
    const email = "pilot-keep-clerk@example.com";
    const fromA = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Keep Clerk",
      role: "CLERK",
    });
    const tokenA = !(fromA instanceof Response) ? fromA.path ?? "" : "";
    expect(tokenA).toContain("/reset-password?token=");
    const token = tokenA.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: redeem } = await import("../src/app/api/auth/reset-password/route");
    expect((await redeem(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "keep-clerk-password" }),
    }))).status).toBe(200);

    const { POST: staff } = await import("../src/app/api/staff/route");
    const ownerCookie = await signInOwner();
    const handoff = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: ownerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: (await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [email]))!.user_sub }),
    }));
    expect(handoff.status, await handoff.clone().text()).toBe(200);
    const handoffToken = ((await handoff.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(handoffToken).not.toBe("");

    const ownerB = await signIn("pilot-keep-owner@example.com", "store-keep-owner-1");
    const fromB = await staff(new Request("http://127.0.0.1:43123/api/staff?store=pilot-keep-link", {
      method: "POST",
      headers: headers({ cookie: ownerB }),
      body: JSON.stringify({ action: "invite", email, display_name: "Keep Clerk", role: "CLERK" }),
    }));
    expect(fromB.status, await fromB.clone().text()).toBe(200);
    expect((await fromB.json() as { path?: string }).path).toBeUndefined();
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [email]);
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
    const kept = await redeem(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: handoffToken, password: "keep-clerk-password-2" }),
    }));
    expect(kept.status, await kept.clone().text()).toBe(200);
    expect(storeB.id).toBeTruthy();
  });

  it("keeps the original store link when a cross-store invite is refused with the pilot off", async () => {
    setPilot("off");
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("pilot-lockout-off", "pilot-lockout-off@example.com", "staff:pilot-lockout-off", "store-lockout-off-1");
    const email = "pilot-lockout-clerk@example.com";
    const fromA = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Lockout Clerk",
      role: "CLERK",
    });
    expect(fromA instanceof Response).toBe(false);
    const tokenA = !(fromA instanceof Response) ? fromA.path ?? "" : "";
    expect(tokenA).toContain("/reset-password?token=");

    const refused = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: storeB.id,
      invitedBy: "staff:pilot-lockout-off",
      callerRole: "CLERK",
      emailRaw: email,
      displayName: "Lockout Clerk",
      role: "CLERK",
    });
    expect(refused instanceof Response).toBe(true);
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [email]);
    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");
  });
});
