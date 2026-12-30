// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";
import { ensureOwnerStaffAccount, hashPassword, inviteStaff, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { issueTokenPair, revokeRefresh, rotateRefreshToken } from "../src/lib/api-auth";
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

async function unusedTokenCount(email: string): Promise<number> {
  const row = await sqlOne<{ n: string }>(
    `select count(*)::text as n
       from staff_auth_tokens t
       join staff_accounts a on a.id = t.account_id
      where a.email = $1 and t.used_at is null`,
    [email],
  );
  return Number(row?.n ?? 0);
}

async function inviteExistingHttp(cookie: string, store: string, email: string) {
  const { POST: staff } = await import("../src/app/api/staff/route");
  return staff(new Request(`http://127.0.0.1:43123/api/staff?store=${store}`, {
    method: "POST",
    headers: headers({ cookie }),
    body: JSON.stringify({ action: "invite", email, display_name: "Existing Clerk", role: "CLERK" }),
  }));
}

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  await resetPersistedRateLimits();
  await restoreDevOwner();
});

describe("staff handoff and invite review", () => {
  it("blocks a manager from handing off the owner or another store member", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "manager-review@example.com", display_name: "Review Manager", role: "CO_OWNER_MANAGER" }),
    }));
    const token = ((await invited.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "manager-password-1" }),
    }))).status).toBe(200);

    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('review-other-store', 'Review Other', 'Review Other', '1 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(`insert into store_settings (store_id) values ($1) on conflict (store_id) do nothing`, [other!.id]);
    await seedStoreBranding(other!.id, "Review Other", "1 Main Street");
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('other-clerk@example.com', 'staff:other-clerk', 'Other Clerk', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, password_set_at = now()`,
      [await hashPassword("other-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:other-clerk', $1, 'CLERK', 'Other Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set access_status = 'ACTIVE'`,
      [other!.id],
    );

    const managerCookie = await signIn("manager-review@example.com", "manager-password-1");
    const owner = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    const ownerHandoff = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: owner!.user_sub }),
    }));
    expect(ownerHandoff.status).toBe(403);
    expect(responseHasSecret(await ownerHandoff.json() as Record<string, unknown>)).toBe(false);

    const cross = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "handoff", user_sub: "staff:other-clerk" }),
    }));
    expect(cross.status).toBe(403);
    expect(flagship?.id).toBeTruthy();
  });

  it("returns no invite link for an existing password account under owner and app logins", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const created = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "existing-clerk@example.com", display_name: "Existing Clerk", role: "CLERK" }),
    }));
    const token = ((await created.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "existing-clerk-password" }),
    }))).status).toBe(200);

    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('review-invite-store', 'Invite Store', 'Invite Store', '2 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('user:dev', $1, 'OWNER', 'Store owner', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [other!.id],
    );

    const tokensBefore = await unusedTokenCount("existing-clerk@example.com");

    await sql(`reset role`).catch(() => undefined);
    const asOwner = await inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: other!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: "existing-clerk@example.com",
      displayName: "Existing Clerk",
      role: "CLERK",
    });
    expect(asOwner instanceof Response).toBe(false);
    if (!(asOwner instanceof Response)) {
      expect(asOwner.path).toBeUndefined();
      expect(asOwner.existingAccount).toBe(true);
      expect(responseHasSecret(asOwner as unknown as Record<string, unknown>)).toBe(false);
    }

    const asApp = await runWithTenant({ userSub: "user:dev", storeId: other!.id, role: "OWNER" }, () => inviteStaff({
      request: new Request("http://127.0.0.1:43123/api/staff"),
      storeId: other!.id,
      invitedBy: "user:dev",
      callerRole: "OWNER",
      emailRaw: "existing-clerk@example.com",
      displayName: "Existing Clerk",
      role: "CLERK",
    }));
    expect(asApp instanceof Response).toBe(false);
    if (!(asApp instanceof Response)) {
      expect(asApp.path).toBeUndefined();
      expect(asApp.existingAccount).toBe(true);
      expect(responseHasSecret(asApp as unknown as Record<string, unknown>)).toBe(false);
    }

    await sql(`reset role`).catch(() => undefined);
    const ownerLoginInvite = await inviteExistingHttp(cookie, "review-invite-store", "existing-clerk@example.com");
    expect(ownerLoginInvite.status, await ownerLoginInvite.clone().text()).toBe(200);
    const ownerLoginBody = await ownerLoginInvite.json() as Record<string, unknown>;
    expect(responseHasSecret(ownerLoginBody)).toBe(false);
    expect(ownerLoginBody.path).toBeUndefined();
    expect(ownerLoginBody.token).toBeUndefined();
    expect(ownerLoginBody.link).toBeUndefined();

    await sql(`set role cypressbound_app`);
    try {
      const appLoginInvite = await inviteExistingHttp(cookie, "review-invite-store", "existing-clerk@example.com");
      expect(appLoginInvite.status, await appLoginInvite.clone().text()).toBe(200);
      const appLoginBody = await appLoginInvite.json() as Record<string, unknown>;
      expect(responseHasSecret(appLoginBody)).toBe(false);
      expect(appLoginBody.path).toBeUndefined();
      expect(appLoginBody.token).toBeUndefined();
      expect(appLoginBody.link).toBeUndefined();
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }

    expect(await unusedTokenCount("existing-clerk@example.com")).toBe(tokensBefore);
    expect(await signIn("existing-clerk@example.com", "existing-clerk-password")).toBeTruthy();

    const ownerInvite = await staff(new Request("http://127.0.0.1:43123/api/staff?store=review-invite-store", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: OWNER_LOGIN_EMAIL, display_name: "Owner", role: "CLERK" }),
    }));
    expect(ownerInvite.status).toBe(400);
    expect(responseHasSecret(await ownerInvite.json() as Record<string, unknown>)).toBe(false);
  });

  it("does not let a pending re-invite escalate a clerk to manager", async () => {
    await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { POST: staff } = await import("../src/app/api/staff/route");
    const managerInvite = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "manager-escalate@example.com", display_name: "Escalate Manager", role: "CO_OWNER_MANAGER" }),
    }));
    const managerToken = ((await managerInvite.json() as { path?: string }).path ?? "").match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token: managerToken, password: "manager-password-1" }),
    }))).status).toBe(200);

    expect((await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "pending-clerk@example.com", display_name: "Pending Clerk", role: "CLERK" }),
    }))).status).toBe(200);
    const pending = await sqlOne<{ user_sub: string; role: string }>(
      `select m.user_sub, m.role from store_memberships m join staff_accounts a on a.user_sub = m.user_sub where a.email = 'pending-clerk@example.com'`,
    );
    expect(pending?.role).toBe("CLERK");

    const managerCookie = await signIn("manager-escalate@example.com", "manager-password-1");
    const escalate = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: managerCookie }),
      body: JSON.stringify({ action: "invite", email: "pending-clerk@example.com", display_name: "Pending Clerk", role: "CO_OWNER_MANAGER" }),
    }));
    expect(escalate.status).toBe(403);
    const still = await sqlOne<{ role: string; access_status: string }>(
      `select role, access_status from store_memberships where user_sub = $1`,
      [pending!.user_sub],
    );
    expect(still?.role).toBe("CLERK");
    expect(still?.access_status).toBe("PENDING");
  });

  it("blocks authenticated from executing staff definer functions", async () => {
    await restoreDevOwner();
    await sql(`do $$ begin execute format('grant authenticated to %I', current_user); exception when others then null; end $$`);
    await sql(`set role authenticated`);
    try {
      await expect(sql(`select * from app_private.staff_account_by_email($1)`, [OWNER_LOGIN_EMAIL])).rejects.toThrow();
      await expect(sql(`select app_private.staff_set_password($1::uuid, $2)`, ["00000000-0000-4000-8000-000000000001", "x"])).rejects.toThrow();
      await expect(sql(`select app_private.staff_password_hash_for_verify($1::uuid)`, ["00000000-0000-4000-8000-000000000001"])).rejects.toThrow();
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }
    await sql(`set role cypressbound_app`);
    try {
      await expect(sql(`select password_hash from staff_accounts`)).rejects.toThrow();
      const visible = await sqlOne<{ email: string }>(`select email from app_private.staff_account_by_email($1)`, [OWNER_LOGIN_EMAIL]);
      expect(visible?.email).toBe(OWNER_LOGIN_EMAIL);
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }
  });

  it("resets only the successful PIN counter", async () => {
    const flagship = await restoreDevOwner();
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { PUT: savePin } = await import("../src/app/api/v1/staff/pins/route");
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", display_name: "Owner", pin: "2468" }),
    }))).status).toBe(200);
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('pin-clerk@example.com', 'staff:pin-clerk', 'PIN Clerk', 'ACTIVE', $1, now())
       on conflict (email) do nothing`,
      [await hashPassword("pin-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:pin-clerk', $1, 'CLERK', 'PIN Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set access_status = 'ACTIVE'`,
      [flagship!.id],
    );
    expect((await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "staff:pin-clerk", display_name: "PIN Clerk", pin: "1357" }),
    }))).status).toBe(200);

    const { POST: verifyPin } = await import("../src/app/api/v1/staff/pins/verify/route");
    let deviceCookie = "";
    const failed = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "staff:pin-clerk", pin: "0000" }),
    }));
    expect(failed.status).toBe(403);
    deviceCookie = (failed.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("cypressbound_pin_device="))?.split(";")[0] ?? "";
    const before = await sqlOne<{ failed_attempts: number }>(
      `select failed_attempts from store_staff_pins where store_id = $1 and user_sub = 'staff:pin-clerk'`,
      [flagship!.id],
    );
    expect(before?.failed_attempts).toBe(1);

    const ownerOk = await verifyPin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins/verify?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: [cookie, deviceCookie].filter(Boolean).join("; ") }),
      body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
    }));
    expect(ownerOk.status).toBe(200);
    const after = await sqlOne<{ failed_attempts: number }>(
      `select failed_attempts from store_staff_pins where store_id = $1 and user_sub = 'staff:pin-clerk'`,
      [flagship!.id],
    );
    expect(after?.failed_attempts).toBe(1);
  });

  it("issues, refreshes, and revokes API tokens as cypressbound_app", async () => {
    await restoreDevOwner();
    const owner = await sqlOne<{ user_sub: string }>(`select user_sub from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`set role cypressbound_app`);
    try {
      const pair = await issueTokenPair({ userSub: owner!.user_sub, platform: "web" });
      expect(pair.refresh_token).toBeTruthy();
      const rotated = await rotateRefreshToken(pair.refresh_token);
      expect(rotated.ok).toBe(true);
      if (rotated.ok) {
        await revokeRefresh({ userSub: owner!.user_sub, refreshToken: rotated.refresh_token, scope: "device" });
        const reused = await rotateRefreshToken(rotated.refresh_token);
        expect(reused.ok).toBe(false);
      }
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }

    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    await sql(`set role cypressbound_app`);
    try {
      const { POST: token } = await import("../src/app/api/v1/auth/token/route");
      const issued = await token(new Request("http://127.0.0.1:43123/api/v1/auth/token", {
        method: "POST",
        headers: headers({ cookie }),
        body: JSON.stringify({ grant_type: "session" }),
      }));
      expect(issued.status, await issued.clone().text()).toBe(200);
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }
  });

  it("rejects camelCase PIN targets and does not fall back to the caller", async () => {
    const flagship = await restoreDevOwner();
    await sql(`delete from store_staff_pins where store_id = $1`, [flagship!.id]);
    const cookie = await signInOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const { PUT: savePin } = await import("../src/app/api/v1/staff/pins/route");
    const camel = await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ userSub: "staff:someone-else", display_name: "Other", pin: "2468" }),
    }));
    expect(camel.status).toBe(400);
    const missing = await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ display_name: "Owner", pin: "2468" }),
    }));
    expect(missing.status).toBe(400);
    const both = await savePin(new Request(`http://127.0.0.1:43123/api/v1/staff/pins?store=${STORE}`, {
      method: "PUT",
      headers: headers({ cookie }),
      body: JSON.stringify({ user_sub: "user:dev", userSub: "staff:someone-else", pin: "2468" }),
    }));
    expect(both.status).toBe(400);
    const ownerPin = await sqlOne<{ n: string }>(`select count(*)::text as n from store_staff_pins where user_sub = 'user:dev'`);
    expect(ownerPin?.n).toBe("0");
  });
});
