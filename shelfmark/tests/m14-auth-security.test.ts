// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL, verifyPassword } from "../src/lib/staff-auth";
import { hashPassword as hashCustomerPassword, verifyPassword as verifyCustomerPassword } from "../src/lib/customer-auth";
import { issueTokenPair, rotateRefreshToken } from "../src/lib/api-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { STAFF_PIN_DEVICE_COOKIE } from "../src/lib/staff-pins";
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

function cookieFrom(response: Response, name = "cypressbound_staff"): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  const session = raw.find((value) => value.startsWith(`${name}=`));
  return session?.split(";")[0] ?? "";
}

function signedOutFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.find((value) => value.startsWith("cypressbound_staff_signed_out="))?.split(";")[0] ?? "";
}

async function signInOwner(password = "printed-page-owner") {
  const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword(password)]);
  const { POST } = await import("../src/app/api/auth/sign-in/route");
  const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password }),
  }));
  expect(signed.status, await signed.clone().text()).toBe(200);
  return cookieFrom(signed);
}

const previousOwnerEmails = process.env.FLAGSHIP_OWNER_EMAILS;

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  delete process.env.RESEND_API_KEY;
  if (previousOwnerEmails === undefined) delete process.env.FLAGSHIP_OWNER_EMAILS;
  else process.env.FLAGSHIP_OWNER_EMAILS = previousOwnerEmails;
  await resetPersistedRateLimits();
  await restoreDevOwner();
});

describe("milestone 14 staff sign-in security", () => {
  it("stores scrypt parameters with the hash and still verifies older hashes", async () => {
    const stored = await hashPassword("printed-page-owner");
    expect(stored.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("printed-page-owner", stored)).toBe(true);
    expect(await verifyPassword("wrong-password", stored)).toBe(false);
    const legacy = "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    expect(await verifyPassword("anything-at-all", legacy)).toBe(false);
    const customer = await hashCustomerPassword("correct horse");
    expect(customer.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyCustomerPassword("correct horse", customer)).toBe(true);
    expect(await verifyCustomerPassword("nope", null)).toBe(false);
  });

  it("ignores a real or local viewer after sign-out until the next staff sign-in", async () => {
    await restoreDevOwner();
    const { GET } = await import("../src/app/api/bootstrap/route");
    const before = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, { headers: headers() }));
    expect(before.status).toBe(200);

    const { POST: signOut } = await import("../src/app/api/auth/sign-out/route");
    const out = await signOut(new Request("http://127.0.0.1:43123/api/auth/sign-out", {
      method: "POST",
      headers: headers(),
      body: "{}",
    }));
    expect(out.status).toBe(200);
    const signedOut = signedOutFrom(out);
    expect(signedOut).toContain("cypressbound_staff_signed_out=1");

    const blocked = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: signedOut }),
    }));
    expect(blocked.status).toBe(401);

    process.env.CURSOR_APP_ID = "test-app";
    const realViewerBlocked = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: signedOut }),
    }));
    expect(realViewerBlocked.status).toBe(401);
    delete process.env.CURSOR_APP_ID;

    const cookie = await signInOwner();
    const again = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    expect(again.status).toBe(200);
  });

  it("requires the current password to change a signed-in password and ends other sessions", async () => {
    await restoreDevOwner();
    const first = await signInOwner("printed-page-owner");
    const second = await signInOwner("printed-page-owner");
    process.env.CURSOR_APP_ID = "test-app";
    const { POST } = await import("../src/app/api/auth/set-password/route");
    const missing = await POST(new Request("http://127.0.0.1:43123/api/auth/set-password", {
      method: "POST",
      headers: headers({ cookie: second }),
      body: JSON.stringify({ password: "changed-owner-password" }),
    }));
    expect(missing.status).toBe(400);

    const changed = await POST(new Request("http://127.0.0.1:43123/api/auth/set-password", {
      method: "POST",
      headers: headers({ cookie: second }),
      body: JSON.stringify({ password: "changed-owner-password", current_password: "printed-page-owner" }),
    }));
    expect(changed.status, await changed.clone().text()).toBe(200);
    const nextCookie = cookieFrom(changed);

    const { GET } = await import("../src/app/api/bootstrap/route");
    const stale = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: first }),
    }));
    expect(stale.status).toBe(401);
    const fresh = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: nextCookie }),
    }));
    expect(fresh.status).toBe(200);
  });

  it("does not turn a disabled membership back on by re-inviting", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-reinvite@example.com", display_name: "Counter Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const path = (await invited.json() as { path?: string }).path ?? "";
    const token = path.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "clerk-password-1" }),
    }))).status).toBe(200);

    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-reinvite@example.com'`);
    const off = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: clerk!.user_sub }),
    }));
    expect(off.status).toBe(200);

    const again = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-reinvite@example.com", display_name: "Counter Clerk", role: "CLERK" }),
    }));
    expect(again.status).toBe(400);
    const stillOff = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1`,
      [clerk!.user_sub],
    );
    expect(stillOff?.access_status).toBe("DISABLED");

    const restored = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "reactivate", user_sub: clerk!.user_sub }),
    }));
    expect(restored.status, await restored.clone().text()).toBe(200);
    const on = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1`,
      [clerk!.user_sub],
    );
    expect(on?.access_status).toBe("ACTIVE");
  });

  it("invalidates other outstanding invite and reset tokens when one is issued or used", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-token@example.com", display_name: "Token Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-token@example.com'`);
    const first = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "handoff", user_sub: clerk!.user_sub }),
    }));
    const firstPath = (await first.json() as { path?: string }).path ?? "";
    const firstToken = firstPath.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const second = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "handoff", user_sub: clerk!.user_sub }),
    }));
    const secondPath = (await second.json() as { path?: string }).path ?? "";
    const secondToken = secondPath.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(firstToken).not.toBe(secondToken);

    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    const stale = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: firstToken, password: "clerk-password-old" }),
    }));
    expect(stale.status).toBe(400);
    const used = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: secondToken, password: "clerk-password-new" }),
    }));
    expect(used.status).toBe(200);
    const reused = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: secondToken, password: "clerk-password-again" }),
    }));
    expect(reused.status).toBe(400);
  });

  it("rejects authorization_code grants and rate-limits token and refresh", async () => {
    await restoreDevOwner();
    await resetPersistedRateLimits();
    const { POST: token } = await import("../src/app/api/v1/auth/token/route");
    const rejected = await token(new Request("http://127.0.0.1:43123/api/v1/auth/token", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ grant_type: "authorization_code", code: "anything" }),
    }));
    expect(rejected.status).toBe(400);

    await resetPersistedRateLimits();
    let limited = false;
    for (let i = 0; i < 22; i += 1) {
      const response = await token(new Request("http://127.0.0.1:43123/api/v1/auth/token", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ grant_type: "session" }),
      }));
      if (response.status === 429) limited = true;
    }
    expect(limited).toBe(true);

    await resetPersistedRateLimits();
    const { POST: refresh } = await import("../src/app/api/v1/auth/refresh/route");
    let refreshLimited = false;
    for (let i = 0; i < 32; i += 1) {
      const response = await refresh(new Request("http://127.0.0.1:43123/api/v1/auth/refresh", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ refresh_token: "missing" }),
      }));
      if (response.status === 429) refreshLimited = true;
    }
    expect(refreshLimited).toBe(true);
  });

  it("rotates refresh tokens atomically and revokes the family on reuse", async () => {
    await restoreDevOwner();
    const pair = await issueTokenPair({ userSub: "user:dev", platform: "web" });
    const [first, second] = await Promise.all([
      rotateRefreshToken(pair.refresh_token),
      rotateRefreshToken(pair.refresh_token),
    ]);
    const wins = [first, second].filter((row) => row.ok);
    expect(wins).toHaveLength(1);
    const reused = await rotateRefreshToken(pair.refresh_token);
    expect(reused.ok).toBe(false);
    if (wins[0]?.ok) {
      const afterReuse = await rotateRefreshToken(wins[0].refresh_token);
      expect(afterReuse.ok).toBe(false);
    }
  });

  it("rejects a bearer token after that store membership is turned off", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-bearer@example.com", display_name: "Bearer Clerk", role: "CLERK" }),
    }));
    const tokenPath = (await invited.json() as { path?: string }).path ?? "";
    const inviteToken = tokenPath.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: inviteToken, password: "clerk-password-1" }),
    }))).status).toBe(200);
    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const clerkSign = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "clerk-bearer@example.com", password: "clerk-password-1" }),
    }));
    const clerkCookie = cookieFrom(clerkSign);
    const { POST: issue } = await import("../src/app/api/v1/auth/token/route");
    const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/auth/token", {
      method: "POST",
      headers: headers({ cookie: clerkCookie }),
      body: JSON.stringify({ grant_type: "session" }),
    }));
    expect(issued.status, await issued.clone().text()).toBe(200);
    const pair = await issued.json() as { data: { access_token: string; refresh_token: string } };
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-bearer@example.com'`);
    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: clerk!.user_sub }),
    }))).status).toBe(200);

    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    const { GET: orgs } = await import("../src/app/api/v1/staff/organizations/route");
    const blocked = await orgs(new Request("http://127.0.0.1:43123/api/v1/staff/organizations", {
      headers: {
        authorization: `Bearer ${pair.data.access_token}`,
        "x-store-id": flagship!.id,
      },
    }));
    expect([401, 403]).toContain(blocked.status);
    const { POST: refresh } = await import("../src/app/api/v1/auth/refresh/route");
    const refreshed = await refresh(new Request("http://127.0.0.1:43123/api/v1/auth/refresh", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ refresh_token: pair.data.refresh_token }),
    }));
    expect(refreshed.status).toBe(401);
  });

  it("rejects owner grants, last-owner removal, and manager self-promotion", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const owner = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    const grant = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "role", user_sub: owner!.user_sub, role: "OWNER" }),
    }));
    expect(grant.status).toBe(400);
    const demote = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "role", user_sub: owner!.user_sub, role: "CLERK" }),
    }));
    expect(demote.status).toBe(400);
    const off = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: owner!.user_sub }),
    }));
    expect(off.status).toBe(400);
  });

  it("keeps staff auth tables isolated under cypressbound_app and bootstraps the owner", async () => {
    await restoreDevOwner();
    await sql(`delete from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`set role cypressbound_app`);
    try {
      await sql(`select set_config('app.current_user_sub', '', false)`);
      await sql(`select set_config('app.current_store_id', '', false)`);
      const hidden = await sql<{ id: string }>(`select id from staff_accounts`);
      expect(hidden).toHaveLength(0);
      await ensureOwnerStaffAccount();
      const bootstrapped = await sqlOne<{ email: string }>(
        `select email from app_private.staff_account_by_email($1)`,
        [OWNER_LOGIN_EMAIL],
      );
      expect(bootstrapped?.email).toBe(OWNER_LOGIN_EMAIL);
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }
  });

  it("lets only one of two parallel resets succeed", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-parallel@example.com", display_name: "Parallel Clerk", role: "CLERK" }),
    }));
    const inviteToken = ((await invited.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: setPassword } = await import("../src/app/api/auth/reset-password/route");
    expect((await setPassword(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: inviteToken, password: "clerk-password-1" }),
    }))).status).toBe(200);
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-parallel@example.com'`);
    const link = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "handoff", user_sub: clerk!.user_sub }),
    }));
    const token = ((await link.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    const results = await Promise.all([
      reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ token, password: "parallel-password-a" }),
      })),
      reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ token, password: "parallel-password-b" }),
      })),
    ]);
    expect(results.filter((row) => row.status === 200)).toHaveLength(1);
    expect(results.filter((row) => row.status === 400)).toHaveLength(1);
  });

  it("disables a PIN on deactivation and locks one clerk PIN without locking another", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-pin@example.com", display_name: "PIN Clerk", role: "CLERK" }),
    }));
    const inviteToken = ((await invited.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: inviteToken, password: "clerk-password-1" }),
    }))).status).toBe(200);
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-pin@example.com'`);

    const { PUT: savePin } = await import("../src/app/api/v1/staff/pins/route");
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", display_name: "Owner", pin: "2468" }),
    }))).status).toBe(200);
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: clerk!.user_sub, display_name: "PIN Clerk", pin: "1357" }),
    }))).status).toBe(200);

    const { POST: verifyPin } = await import("../src/app/api/v1/staff/pins/verify/route");
    let deviceCookie = "";
    const pinHeaders = () => headers({ cookie: [cookie, deviceCookie].filter(Boolean).join("; ") });
    const rememberDevice = (response: Response) => {
      const raw = response.headers.getSetCookie?.() ?? [];
      const device = raw.find((value) => value.startsWith(`${STAFF_PIN_DEVICE_COOKIE}=`));
      if (device) deviceCookie = device.split(";")[0] ?? deviceCookie;
    };
    for (let i = 0; i < 5; i += 1) {
      const failed = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
        method: "POST",
        headers: pinHeaders(),
        body: JSON.stringify({ user_sub: clerk!.user_sub, pin: "0000" }),
      }));
      rememberDevice(failed);
      expect([403, 423]).toContain(failed.status);
    }
    const locked = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: pinHeaders(),
      body: JSON.stringify({ user_sub: clerk!.user_sub, pin: "1357" }),
    }));
    rememberDevice(locked);
    expect(locked.status).toBe(423);

    const otherClerk = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: pinHeaders(),
      body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
    }));
    expect(otherClerk.status, await otherClerk.clone().text()).toBe(200);

    const { POST: clear } = await import("../src/app/api/v1/staff/pins/route");
    const cleared = await clear(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "clear_lockout", user_sub: clerk!.user_sub }),
    }));
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    const unlocked = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: pinHeaders(),
      body: JSON.stringify({ user_sub: clerk!.user_sub, pin: "1357" }),
    }));
    expect(unlocked.status).toBe(200);

    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: clerk!.user_sub }),
    }))).status).toBe(200);
    const pin = await sqlOne<{ active: boolean }>(
      `select active from store_staff_pins where store_id = $1 and user_sub = $2`,
      [flagship!.id, clerk!.user_sub],
    );
    expect(pin?.active).toBe(false);
    expect(deviceCookie.startsWith(`${STAFF_PIN_DEVICE_COOKIE}=`)).toBe(true);
  });

  it("runs a dummy customer hash for unknown emails and keeps invite links out of logs", async () => {
    const route = await readFile(path.join(ROOT, "src/app/api/v1/customer/auth/password/route.ts"), "utf8");
    expect(route).toContain("account?.password_hash ?? null");
    const mail = await readFile(path.join(ROOT, "src/lib/staff-mail.ts"), "utf8");
    expect(mail).not.toMatch(/console\.(log|info|debug|error)/);
    const card = await readFile(path.join(ROOT, "src/components/StaffManagementCard.tsx"), "utf8");
    expect(card).toContain("Copy invite link");
    expect(card).toContain("Copy password reset link");
    expect(card).toContain("Email isn't set up yet. Copy this link and give it to them in person or by text.");
    const modal = await readFile(path.join(ROOT, "src/components/support/SupportTicketModal.tsx"), "utf8");
    expect(modal).toContain("Please never paste passwords, Square connection codes, or credit card numbers.");
    const app = await readFile(path.join(ROOT, "src/components/CypressboundApp.tsx"), "utf8");
    expect(app).toContain("Mobile & Counter Hardware");
    const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")) as { dependencies: { next: string } };
    expect(pkg.dependencies.next).toBe("15.5.31");
  });

  it("keeps invite and deactivate scoped to one store", async () => {
    await restoreDevOwner();
    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('other-store-m14', 'Other Store', 'Other Store', '1 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('user:other-owner', $1, 'OWNER', 'Other Owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );
    await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [other!.id]);
    await seedStoreBranding(other!.id, "Other Store", "1 Main Street");
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-cross@example.com", display_name: "Cross Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-cross@example.com'`);
    const otherMembership = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where user_sub = $1 and store_id = $2`,
      [clerk!.user_sub, other!.id],
    );
    expect(otherMembership?.n).toBe("0");

    const token = ((await invited.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "clerk-password-1" }),
    }))).status).toBe(200);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ($1, $2, 'CLERK', 'Cross Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set access_status = 'ACTIVE'`,
      [clerk!.user_sub, other!.id],
    );
    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: clerk!.user_sub }),
    }))).status).toBe(200);
    const flagshipStatus = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1 and store_id = (select id from stores where slug = $2)`,
      [clerk!.user_sub, STORE],
    );
    const otherStatus = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1 and store_id = $2`,
      [clerk!.user_sub, other!.id],
    );
    expect(flagshipStatus?.access_status).toBe("DISABLED");
    expect(otherStatus?.access_status).toBe("ACTIVE");

    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const clerkSign = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "clerk-cross@example.com", password: "clerk-password-1" }),
    }));
    expect(clerkSign.status).toBe(200);
    const clerkCookie = cookieFrom(clerkSign);
    const { GET } = await import("../src/app/api/bootstrap/route");
    const flagshipBoot = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: clerkCookie }),
    }));
    expect(flagshipBoot.status).toBe(403);
    const otherBoot = await GET(new Request("http://127.0.0.1:43123/api/bootstrap?store=other-store-m14", {
      headers: headers({ cookie: clerkCookie }),
    }));
    expect(otherBoot.status, await otherBoot.clone().text()).toBe(200);
  });

  it("blocks a manager from granting owner, changing their own role, or turning the owner off", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "manager-m14@example.com", display_name: "Store Manager", role: "CO_OWNER_MANAGER" }),
    }));
    const token = ((await invited.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "manager-password-1" }),
    }))).status).toBe(200);
    const manager = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'manager-m14@example.com'`);
    const owner = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const managerSign = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "manager-m14@example.com", password: "manager-password-1" }),
    }));
    const managerCookie = cookieFrom(managerSign);
    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "role", user_sub: manager!.user_sub, role: "OWNER" }),
    }))).status).toBe(400);
    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "role", user_sub: manager!.user_sub, role: "CLERK" }),
    }))).status).toBe(400);
    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: owner!.user_sub }),
    }))).status).toBe(400);
  });

  it("returns a one-time invite path when mail is off and does not write the token to the outbox", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { GET, POST: staff } = await import("../src/app/api/staff/route");
    const listed = await GET(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    expect(await listed.json()).toMatchObject({ emailDelivery: false });
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-copy@example.com", display_name: "Copy Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const body = await invited.json() as { path?: string; message?: string };
    expect(body.message).toBe("Email isn't set up yet. Copy this link and give it to them in person or by text.");
    expect(body.path).toMatch(/^\/reset-password\?token=/);
    const token = body.path?.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const outbox = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_mail_outbox where body_text like $1`,
      [`%${token}%`],
    );
    expect(outbox?.n).toBe("0");
    const clerk = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = 'clerk-copy@example.com'`);
    const handoff = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "handoff", user_sub: clerk!.user_sub }),
    }));
    expect(handoff.status).toBe(200);
    const handoffBody = await handoff.json() as { path?: string; message?: string };
    expect(handoffBody.message).toBe("Email isn't set up yet. Copy this link and give it to them in person or by text.");
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    const stale = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "clerk-password-1" }),
    }));
    expect(stale.status).toBe(400);
  });

  it("lets a signed-in owner claim or create a store before any membership exists", async () => {
    process.env.FLAGSHIP_OWNER_EMAILS = "dev@example.com";
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`delete from store_memberships where store_id = $1 or user_sub = $2`, [flagship!.id, "user:dev"]);
    const { POST } = await import("../src/app/api/onboarding/route");
    const claimed = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "claim-flagship" }),
    }));
    expect(claimed.status, await claimed.clone().text()).toBe(200);
  });

  it("tells the owner to hand over a reset when mail is not configured", async () => {
    await restoreDevOwner();
    await resetPersistedRateLimits();
    const { POST: forgot } = await import("../src/app/api/auth/forgot-password/route");
    const asked = await forgot(new Request("http://127.0.0.1:43123/api/auth/forgot-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL }),
    }));
    expect(asked.status).toBe(200);
    expect(await asked.json()).toMatchObject({
      message: "Ask your store owner or manager to reset your password.",
      emailDelivery: false,
    });
  });
});
