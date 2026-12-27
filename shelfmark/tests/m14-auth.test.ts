// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";

const STORE = "the-printed-page-ingram";
const API = path.resolve(__dirname, "../src/app/api");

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
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
}

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  const session = raw.find((value) => value.startsWith("cypressbound_staff="));
  return session?.split(";")[0] ?? "";
}

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  delete process.env.RESEND_API_KEY;
  await resetPersistedRateLimits();
  await restoreDevOwner();
});

describe("milestone 14 staff sign-in", () => {
  it("signs in with the mapped owner account and rejects a wrong password", async () => {
    await restoreDevOwner();
    const account = await sqlOne<{ id: string; user_sub: string }>(
      `select id, user_sub from staff_accounts where email = $1`,
      [OWNER_LOGIN_EMAIL],
    );
    expect(account?.user_sub).toBe("user:dev");
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [
      account!.id,
      await hashPassword("printed-page-owner"),
    ]);

    const { POST } = await import("../src/app/api/auth/sign-in/route");
    const bad = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "wrong-password" }),
    }));
    expect(bad.status).toBe(401);
    expect(await bad.json()).toMatchObject({ error: "That email or password did not match." });

    const missing = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }),
    }));
    expect(missing.status).toBe(401);
    expect(await missing.json()).toMatchObject({ error: "That email or password did not match." });

    const ok = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
    }));
    expect(ok.status).toBe(200);
    const cookie = cookieFrom(ok);
    expect(cookie).toContain("cypressbound_staff=");
    expect(ok.headers.get("set-cookie") || "").toMatch(/HttpOnly/i);

    process.env.CURSOR_APP_ID = "test-app";
    const { GET } = await import("../src/app/api/bootstrap/route");
    const boot = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    expect(boot.status).toBe(200);
    const body = await boot.json() as { store: { slug: string }; role: string };
    expect(body.store.slug).toBe(STORE);
    expect(body.role).toBe("OWNER");
  });

  it("sends a single-use reset link and lets the owner set a password", async () => {
    await restoreDevOwner();
    await resetPersistedRateLimits();
    process.env.RESEND_API_KEY = "re_test_staff_mail";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;
    const { POST: forgot } = await import("../src/app/api/auth/forgot-password/route");
    const asked = await forgot(new Request("http://127.0.0.1:43123/api/auth/forgot-password", {
      method: "POST",
      headers: headers({ "x-forwarded-host": "evil.example" }),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL }),
    }));
    expect(asked.status).toBe(200);
    const askedBody = await asked.json() as { message: string };
    expect(askedBody.message).toBe("If that email has a CypressBound account, we sent a reset link.");

    const unknown = await forgot(new Request("http://127.0.0.1:43123/api/auth/forgot-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "nobody@example.com" }),
    }));
    expect(await unknown.json()).toMatchObject({ message: askedBody.message });

    const mail = await sqlOne<{ body_text: string; subject: string }>(
      `select body_text, subject from staff_mail_outbox where to_email = $1 order by created_at desc limit 1`,
      [OWNER_LOGIN_EMAIL],
    );
    globalThis.fetch = originalFetch;
    expect(mail?.subject).toMatch(/password/i);
    expect(mail?.body_text).toContain("CypressBound");
    expect(mail?.body_text).toContain("610 Highway 39, Unit B, Ingram, TX 78025");
    expect(mail?.body_text).toContain("https://cypressbound.apps.grok.bot/reset-password?token=");
    expect(mail?.body_text).not.toContain("evil.example");
    expect(mail?.body_text).not.toContain("aaron@rampartvigilance.com");
    const token = mail?.body_text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(token.length).toBeGreaterThan(10);

    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    const saved = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "first-owner-password" }),
    }));
    expect(saved.status).toBe(200);
    const reused = await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "another-owner-password" }),
    }));
    expect(reused.status).toBe(400);

    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "first-owner-password" }),
    }));
    expect(signed.status).toBe(200);
  });

  it("lets an owner invite staff, change a role, and block a turned-off account", async () => {
    await restoreDevOwner();
    const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2 where id = $1`, [owner!.id, await hashPassword("printed-page-owner")]);
    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
    }));
    const cookie = cookieFrom(signed);
    process.env.CURSOR_APP_ID = "test-app";

    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk@example.com", display_name: "Counter Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const invitedBody = await invited.json() as { path?: string };

    const clerk = await sqlOne<{ user_sub: string; id: string }>(
      `select user_sub, id from staff_accounts where email = 'clerk@example.com'`,
    );
    expect(clerk?.user_sub).toBeTruthy();
    const pending = await sqlOne<{ access_status: string }>(
      `select access_status from store_memberships where user_sub = $1`,
      [clerk!.user_sub],
    );
    expect(pending?.access_status).toBe("PENDING");
    const token = invitedBody.path?.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    const { POST: reset } = await import("../src/app/api/auth/reset-password/route");
    expect((await reset(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token, password: "clerk-password-1" }),
    }))).status).toBe(200);

    const clerkSign = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "clerk@example.com", password: "clerk-password-1" }),
    }));
    const clerkCookie = cookieFrom(clerkSign);
    const clerkManage = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie: clerkCookie }),
      body: JSON.stringify({ action: "invite", email: "other@example.com", display_name: "Other", role: "CLERK" }),
    }));
    expect(clerkManage.status).toBe(403);
    const { GET: listStaff } = await import("../src/app/api/staff/route");
    const clerkList = await listStaff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      headers: headers({ cookie: clerkCookie }),
    }));
    expect(clerkList.status).toBe(200);
    const clerkBody = await clerkList.json() as { members?: Array<{ email: string | null; role: string }> };
    expect(clerkBody.members?.some((member) => member.role === "CLERK")).toBe(true);
    expect(clerkBody.members?.every((member) => member.email == null)).toBe(true);

    const promoted = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "role", user_sub: clerk!.user_sub, role: "CO_OWNER_MANAGER" }),
    }));
    expect(promoted.status).toBe(200);
    const role = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1`,
      [clerk!.user_sub],
    );
    expect(role?.role).toBe("CO_OWNER_MANAGER");

    const off = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "deactivate", user_sub: clerk!.user_sub }),
    }));
    expect(off.status).toBe(200);
    const blocked = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "clerk@example.com", password: "clerk-password-1" }),
    }));
    expect(blocked.status).toBe(401);

    const { GET } = await import("../src/app/api/bootstrap/route");
    const stale = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
      headers: headers({ cookie: clerkCookie }),
    }));
    expect(stale.status).toBe(401);
  });

  it("keeps store data when the Printed Page owner is mapped to the staff account", async () => {
    await restoreDevOwner();
    const before = await sqlOne<{ catalog: string; sales: string; specials: string; news: string; tickets: string }>(
      `select
         (select count(*)::text from catalog_items) as catalog,
         (select count(*)::text from sale_receipts) as sales,
         (select count(*)::text from special_orders) as specials,
         (select count(*)::text from newsletter_subscribers) as news,
         (select count(*)::text from support_tickets) as tickets`,
    );
    await ensureOwnerStaffAccount();
    const after = await sqlOne<{ catalog: string; sales: string; specials: string; news: string; tickets: string }>(
      `select
         (select count(*)::text from catalog_items) as catalog,
         (select count(*)::text from sale_receipts) as sales,
         (select count(*)::text from special_orders) as specials,
         (select count(*)::text from newsletter_subscribers) as news,
         (select count(*)::text from support_tickets) as tickets`,
    );
    expect(after).toEqual(before);
    const mapped = await sqlOne<{ email: string; user_sub: string }>(
      `select email, user_sub from staff_accounts where email = $1`,
      [OWNER_LOGIN_EMAIL],
    );
    expect(mapped?.user_sub).toBe("user:dev");
    const migration = await (await import("node:fs/promises")).readFile(path.resolve(__dirname, "../migrations/030_staff_sign_in.sql"), "utf8");
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
    expect(migration).toContain("purchase_order_lines_tenant");
    expect(migration).toContain("REFERENCES public.stores(id)");
    const forced = await sql<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('staff_accounts', 'staff_sessions', 'staff_auth_tokens', 'staff_invites', 'staff_mail_outbox', 'purchase_order_lines')`,
    );
    expect(forced).toHaveLength(6);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);
  });

  it("lets a store member read purchase-order lines as cypressbound_app without store context", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`set role cypressbound_app`);
    try {
      const role = await sqlOne<{ current_user: string }>(`select current_user`);
      expect(role?.current_user).toBe("cypressbound_app");
      await sql(`select set_config('app.current_user_sub', 'user:dev', false)`);
      await sql(`select set_config('app.current_store_id', '', false)`);
      const rows = await sql<{ id: string }>(`select id from purchase_order_lines where store_id = $1`, [flagship!.id]);
      expect(Array.isArray(rows)).toBe(true);
    } finally {
      await sql(`reset role`).catch(() => undefined);
    }
  });

  it("keeps staff sign-in working when the database role is cypressbound_app", async () => {
    await restoreDevOwner();
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2 where id = $1`, [account!.id, await hashPassword("printed-page-owner")]);
    await sql(`set role cypressbound_app`);
    try {
      const { POST } = await import("../src/app/api/auth/sign-in/route");
      const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
      }));
      expect(signed.status, await signed.clone().text()).toBe(200);
      const cookie = cookieFrom(signed);
      process.env.CURSOR_APP_ID = "test-app";
      const { GET } = await import("../src/app/api/bootstrap/route");
      const boot = await GET(new Request(`http://127.0.0.1:43123/api/bootstrap?store=${STORE}`, {
        headers: headers({ cookie }),
      }));
      expect(boot.status, await boot.clone().text()).toBe(200);
    } finally {
      await sql(`reset role`).catch(() => undefined);
      delete process.env.CURSOR_APP_ID;
    }
  });

  it("rejects store API routes when there is no staff session and no viewer header", async () => {
    await restoreDevOwner();
    process.env.CURSOR_APP_ID = "test-app";
    const routes: string[] = [];
    async function walk(dir: string) {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(next);
        else if (entry.name === "route.ts") routes.push(next);
      }
    }
    await walk(API);
    const open = routes.filter((file) => {
      const rel = file.slice(API.length).replaceAll("\\", "/");
      return rel.startsWith("/public/")
        || rel.startsWith("/v1/public/")
        || rel.startsWith("/webhooks/")
        || rel.startsWith("/v1/webhooks/")
        || rel.startsWith("/v1/customer/")
        || rel.startsWith("/auth/")
        || rel === "/health/route.ts"
        || rel === "/ready/route.ts"
        || rel === "/v1/auth/refresh/route.ts";
    });
    const guarded = routes.filter((file) => !open.includes(file));
    expect(guarded.length).toBeGreaterThan(40);
    for (const file of guarded) {
      const mod = await import(file) as Record<string, ((request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>) | undefined>;
      const method = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).find((name) => typeof mod[name] === "function");
      expect(method, file).toBeTruthy();
      const handler = mod[method!];
      const response = await handler!(new Request(`http://127.0.0.1:43123/api/check?store=${STORE}`, {
        method,
        headers: headers(),
        body: method === "GET" ? undefined : "{}",
      }), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001", kind: "catalog", storeSlug: STORE, buybackId: "00000000-0000-4000-8000-000000000001", cid: "00000000-0000-4000-8000-000000000001" }) });
      expect(response.status, `${file} ${await response.clone().text()}`).toBe(401);
    }
  });
});
