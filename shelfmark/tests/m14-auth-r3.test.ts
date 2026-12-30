// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomBytes } from "node:crypto";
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
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { seedStoreBranding } from "../src/lib/branding";
import { singleStorePilotOn } from "../src/lib/pilot";

const pilotAtLoad = process.env.CYPRESSBOUND_SINGLE_STORE_PILOT;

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

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function tokenFromPath(path: string | undefined): string {
  return path?.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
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
  return { status: signed.status, cookie: cookieFrom(signed) };
}

async function signInOwner(password = "printed-page-owner") {
  const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [owner!.id, await hashPassword(password)]);
  const signed = await signIn(OWNER_LOGIN_EMAIL, password);
  expect(signed.status).toBe(200);
  return signed.cookie;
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

async function redeem(token: string, password: string) {
  const { POST } = await import("../src/app/api/auth/reset-password/route");
  return POST(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ token, password }),
  }));
}

describe("staff link redeem checks", () => {
  afterEach(async () => {
    if (pilotAtLoad === undefined) delete (process.env as Record<string, string | undefined>).CYPRESSBOUND_SINGLE_STORE_PILOT;
    else process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = pilotAtLoad;
    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    await resetPersistedRateLimits();
  });

  it("keeps store A's invite link after store B invites the same new email as manager", async () => {
    const flagship = await restoreDevOwner();
    const ownerCookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("r3-store-b", "r3-owner-b@example.com", "staff:r3-owner-b", "store-b-owner-1");
    const email = "r3-race-keep@example.com";

    const fromA = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Kept Invite",
      role: "CLERK",
    });
    expect(fromA instanceof Response).toBe(false);
    const tokenA = !(fromA instanceof Response) ? tokenFromPath(fromA.path) : "";
    expect(tokenA).not.toBe("");

    const ownerB = await signIn("r3-owner-b@example.com", "store-b-owner-1");
    expect(ownerB.status).toBe(200);
    const { POST: staff } = await import("../src/app/api/staff/route");
    const fromB = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=r3-store-b`, {
      method: "POST",
      headers: headers({ cookie: ownerB.cookie }),
      body: JSON.stringify({ action: "invite", email, display_name: "Kept Invite", role: "CO_OWNER_MANAGER" }),
    }));
    const account = await sqlOne<{ id: string; user_sub: string; password_hash: string | null }>(
      `select id, user_sub, password_hash from staff_accounts where email = $1`,
      [email],
    );
    if (singleStorePilotOn()) {
      expect(fromB.status, await fromB.clone().text()).toBe(409);
      const unused = await sqlOne<{ n: string }>(
        `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null`,
        [account!.id],
      );
      expect(unused?.n).toBe("1");
      const kept = await redeem(tokenA, "kept-invite-password");
      expect(kept.status, await kept.clone().text()).toBe(200);
      expect(ownerCookie).toBeTruthy();
      return;
    }
    expect(fromB.status, await fromB.clone().text()).toBe(200);
    const bodyB = await fromB.json() as { path?: string; token?: string };
    expect(bodyB.path).toBeUndefined();
    expect(bodyB.token).toBeUndefined();

    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null and store_id is not null`,
      [account!.id],
    );
    expect(unused?.n).toBe("1");

    const used = await redeem(tokenA, "taken-over-password");
    expect(used.status, await used.clone().text()).toBe(200);
    const after = await sqlOne<{ password_hash: string | null }>(`select password_hash from staff_accounts where id = $1`, [account!.id]);
    expect(after?.password_hash).toBeTruthy();

    const signed = await signIn(email, "taken-over-password");
    expect(signed.status).toBe(200);

    const accept = await sqlOne<{ result: string }>(
      `select app_private.staff_accept_pending_invite($1, $2::uuid) as result`,
      [account!.user_sub, storeB.id],
    );
    expect(accept?.result).toBe("ok");
    const manager = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1 and store_id = $2`,
      [account!.user_sub, storeB.id],
    );
    expect(manager?.access_status).toBe("ACTIVE");
    expect(ownerCookie).toBeTruthy();
  });

  it("keeps an outstanding handoff link after an existing user gets a pending second store invite", async () => {
    const flagship = await restoreDevOwner();
    const ownerCookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    await makeStore("r3-store-c", "r3-owner-c@example.com", "staff:r3-owner-c", "store-c-owner-1");
    const email = "r3-existing-clerk@example.com";

    const invited = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Existing Clerk",
      role: "CLERK",
    });
    const inviteToken = !(invited instanceof Response) ? tokenFromPath(invited.path) : "";
    expect((await redeem(inviteToken, "existing-clerk-1")).status).toBe(200);

    const clerk = await sqlOne<{ id: string; user_sub: string }>(
      `select id, user_sub from staff_accounts where email = $1`,
      [email],
    );
    const { POST: staff } = await import("../src/app/api/staff/route");
    const handoff = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: ownerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: clerk!.user_sub }),
    }));
    expect(handoff.status, await handoff.clone().text()).toBe(200);
    const handoffToken = tokenFromPath((await handoff.json() as { path?: string }).path);
    expect(handoffToken).not.toBe("");

    const ownerC = await signIn("r3-owner-c@example.com", "store-c-owner-1");
    const second = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=r3-store-c`, {
      method: "POST",
      headers: headers({ cookie: ownerC.cookie }),
      body: JSON.stringify({ action: "invite", email, display_name: "Existing Clerk", role: "CLERK" }),
    }));
    if (singleStorePilotOn()) {
      expect(second.status).toBe(409);
      const kept = await redeem(handoffToken, "replacement-password");
      expect(kept.status, await kept.clone().text()).toBe(200);
      return;
    }
    expect(second.status).toBe(200);
    expect((await second.json() as { path?: string }).path).toBeUndefined();

    const unused = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and used_at is null and revoked_at is null and store_id is not null`,
      [clerk!.id],
    );
    expect(unused?.n).toBe("1");

    const kept = await redeem(handoffToken, "replacement-password");
    expect(kept.status, await kept.clone().text()).toBe(200);
    expect((await signIn(email, "replacement-password")).status).toBe(200);
  });

  it("keeps a still-unused store link when the other store seat is only pending", async () => {
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("r3-store-d", "r3-owner-d@example.com", "staff:r3-owner-d", "store-d-owner-1");
    const email = "r3-use-time@example.com";
    const invited = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Use Time",
      role: "CLERK",
    });
    expect(!(invited instanceof Response) && invited.path).toBeTruthy();
    const account = await sqlOne<{ id: string; user_sub: string }>(
      `select id, user_sub from staff_accounts where email = $1`,
      [email],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ($1, $2, 'CLERK', 'Use Time', 'PENDING')`,
      [account!.user_sub, storeB.id],
    );
    const raw = randomBytes(32).toString("base64url");
    await sql(
      `select app_private.staff_issue_token($1::uuid, 'INVITE', $2, 72, $3::uuid)`,
      [account!.id, hashToken(raw), flagship!.id],
    );
    const kept = await redeem(raw, "use-time-password");
    expect(kept.status, await kept.clone().text()).toBe(200);
    const after = await sqlOne<{ password_hash: string | null }>(`select password_hash from staff_accounts where id = $1`, [account!.id]);
    expect(after?.password_hash).toBeTruthy();
  });

  it("rejects a still-unused store link when redeem finds another active store", async () => {
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const storeB = await makeStore("r3-store-active", "r3-owner-active@example.com", "staff:r3-owner-active", "store-active-owner-1");
    const email = "r3-active-other@example.com";
    const invited = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Active Other",
      role: "CLERK",
    });
    expect(!(invited instanceof Response) && invited.path).toBeTruthy();
    const account = await sqlOne<{ id: string; user_sub: string }>(
      `select id, user_sub from staff_accounts where email = $1`,
      [email],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ($1, $2, 'CLERK', 'Active Other', 'ACTIVE')`,
      [account!.user_sub, storeB.id],
    );
    const raw = randomBytes(32).toString("base64url");
    await sql(
      `select app_private.staff_issue_token($1::uuid, 'INVITE', $2, 72, $3::uuid)`,
      [account!.id, hashToken(raw), flagship!.id],
    );
    const blocked = await redeem(raw, "active-other-password");
    expect(blocked.status).toBe(400);
    const body = await blocked.json() as { error?: string };
    expect(body.error).toContain("another store");
    const after = await sqlOne<{ password_hash: string | null }>(`select password_hash from staff_accounts where id = $1`, [account!.id]);
    expect(after?.password_hash).toBeNull();
  });

  it("returns the existing pending membership when the same store invites twice at once", async () => {
    const flagship = await restoreDevOwner();
    await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const email = "r3-same-store@example.com";
    const invite = () => inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: flagship!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: email,
      displayName: "Same Store",
      role: "CLERK",
    });
    const [first, second] = await Promise.all([invite(), invite()]);
    expect(first instanceof Response).toBe(false);
    expect(second instanceof Response).toBe(false);
    const account = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [email]);
    const memberships = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where user_sub = $1 and store_id = $2`,
      [account!.user_sub, flagship!.id],
    );
    expect(memberships?.n).toBe("1");
  });

  it("resets only the PIN that just unlocked after its lockout expired", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { PUT: savePin, POST: clearLock } = await import("../src/app/api/v1/staff/pins/route");
    const { POST: verifyPin } = await import("../src/app/api/v1/staff/pins/verify/route");
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", display_name: "Owner", pin: "2468" }),
    }))).status).toBe(200);

    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('r3-pin-clerk@example.com', 'staff:r3-pin-clerk', 'PIN Clerk', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE'`,
      [await hashPassword("r3-pin-clerk-1")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:r3-pin-clerk', $1, 'CLERK', 'PIN Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'CLERK', access_status = 'ACTIVE'`,
      [flagship!.id],
    );
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "staff:r3-pin-clerk", display_name: "PIN Clerk", pin: "1357" }),
    }))).status).toBe(200);

    let deviceCookie = "";
    const remember = (response: Response) => {
      deviceCookie = (response.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("cypressbound_pin_device="))?.split(";")[0] ?? deviceCookie;
    };
    const failed = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "staff:r3-pin-clerk", pin: "0000" }),
    }));
    remember(failed);
    expect(failed.status).toBe(403);
    const ok = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: [cookie, deviceCookie].filter(Boolean).join("; ") }),
      body: JSON.stringify({ user_sub: "staff:r3-pin-clerk", pin: "1357" }),
    }));
    expect(ok.status).toBe(200);
    const kept = await sqlOne<{ failed_attempts: number }>(
      `select failed_attempts from store_staff_pins where store_id = $1 and user_sub = 'staff:r3-pin-clerk'`,
      [flagship!.id],
    );
    expect(kept?.failed_attempts).toBe(1);

    for (let i = 0; i < 5; i += 1) {
      const ownerFail = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
        method: "POST",
        headers: headers({ cookie: [cookie, deviceCookie].filter(Boolean).join("; ") }),
        body: JSON.stringify({ user_sub: "user:dev", pin: "0000" }),
      }));
      remember(ownerFail);
    }
    const ownerPin = await sqlOne<{ failed_attempts: number; locked_until: string | null }>(
      `select failed_attempts, locked_until::text from store_staff_pins where store_id = $1 and user_sub = 'user:dev'`,
      [flagship!.id],
    );
    expect(ownerPin?.failed_attempts).toBeGreaterThanOrEqual(5);
    expect(ownerPin?.locked_until).toBeNull();
    const otherDevice = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
    }));
    expect(otherDevice.status, await otherDevice.clone().text()).toBe(200);

    const clerkSigned = await signIn("r3-pin-clerk@example.com", "r3-pin-clerk-1");
    expect(clerkSigned.status).toBe(200);
    const clerkClear = await clearLock(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: clerkSigned.cookie }),
      body: JSON.stringify({ action: "clear_lockout", user_sub: "user:dev" }),
    }));
    expect(clerkClear.status, await clerkClear.clone().text()).toBe(403);
    const ownerClear = await clearLock(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "clear_lockout", user_sub: "user:dev" }),
    }));
    expect(ownerClear.status).toBe(200);

    await sql(
      `update store_staff_pins set failed_attempts = 5, locked_until = now() - interval '1 minute'
        where store_id = $1 and user_sub = 'staff:r3-pin-clerk'`,
      [flagship!.id],
    );
    const afterExpiry = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "staff:r3-pin-clerk", pin: "1357" }),
    }));
    expect(afterExpiry.status).toBe(200);
    const reset = await sqlOne<{ failed_attempts: number; locked_until: string | null }>(
      `select failed_attempts, locked_until::text from store_staff_pins where store_id = $1 and user_sub = 'staff:r3-pin-clerk'`,
      [flagship!.id],
    );
    expect(reset?.failed_attempts).toBe(0);
    expect(reset?.locked_until).toBeNull();
  });
});
