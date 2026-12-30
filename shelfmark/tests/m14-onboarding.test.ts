// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { ensureOwnerStaffAccount, hashPassword } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { defaultWeekHours } from "../src/lib/store-setup";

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

async function restoreFlagshipOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return flagship;
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
     values ('user:dev', $1, 'OWNER', 'Dev Viewer', 'ACTIVE')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [flagship.id],
  );
  await ensureOwnerStaffAccount();
  return flagship;
}

describe("store setup phase 1", () => {
  afterEach(async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "off";
    delete process.env.CURSOR_APP_ID;
    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    await resetPersistedRateLimits();
  });

  it("keeps the signup and setup screens in plain English", async () => {
    const signup = await readFile("src/components/SignupGate.tsx", "utf8");
    const setup = await readFile("src/components/StoreSetupWizard.tsx", "utf8");
    expect(signup).toContain("Your name");
    expect(signup).toContain("Confirm password");
    expect(signup).toContain("Show");
    expect(signup).toContain("Hide");
    expect(signup).toContain("CypressBound is in early access for one bookstore at a time. New store sign-ups open soon.");
    expect(signup).toContain('href="/get-started"');
    expect(signup).toContain("Request bookstore access");
    expect(signup).toContain("Staff sign in");
    expect(setup).toContain("Save & finish later");
    expect(setup).toContain("See all steps");
    expect(setup).toContain("Copy Monday to weekdays");
    expect(setup).toContain("Same hours every day");
    expect(setup).toContain("Sales tax rate (%)");
    expect(setup).toContain("Skip for now");
    expect(setup).toContain("Store look (optional)");
    expect(`${signup}\n${setup}`).not.toMatch(/window\.(alert|confirm|prompt)/);
  });

  it("rejects new store sign-up while the pilot is on", async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "on";
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/auth/signup/route");
    const before = await sqlOne<{ n: string }>(`select count(*)::text as n from stores`);
    const response = await POST(new Request("http://127.0.0.1:43123/api/auth/signup", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "New Owner",
        email: "new-owner-pilot@example.com",
        password: "new-owner-password",
        confirm: "new-owner-password",
        agreed: true,
      }),
    }));
    expect(response.status).toBe(403);
    const after = await sqlOne<{ n: string }>(`select count(*)::text as n from stores`);
    expect(after?.n).toBe(before?.n);
  });

  it("creates a store account without hosting-platform headers when the pilot is off", async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "off";
    process.env.CURSOR_APP_ID = "test-app";
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/auth/signup/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/auth/signup", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Public Owner",
        email: "public-owner@example.com",
        password: "public-owner-password",
        confirm: "public-owner-password",
        agreed: true,
      }),
    }));
    expect(response.status, await response.clone().text()).toBe(200);
    expect(cookieFrom(response)).toContain("cypressbound_staff=");

    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "on";
    const blocked = await POST(new Request("http://127.0.0.1:43123/api/auth/signup", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Pilot Owner",
        email: "pilot-owner@example.com",
        password: "pilot-owner-password",
        confirm: "pilot-owner-password",
        agreed: true,
      }),
    }));
    expect(blocked.status).toBe(403);

    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "off";
    const noTerms = await POST(new Request("http://127.0.0.1:43123/api/auth/signup", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Terms Owner",
        email: "terms-owner@example.com",
        password: "terms-owner-password",
        confirm: "terms-owner-password",
        agreed: false,
      }),
    }));
    expect(noTerms.status).toBe(400);
  });

  it("creates an owner account and saves store details when the pilot is off", async () => {
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "off";
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/auth/signup/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/auth/signup", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "River Owner",
        email: "river-owner@example.com",
        password: "river-owner-password",
        confirm: "river-owner-password",
        agreed: true,
      }),
    }));
    expect(created.status, await created.clone().text()).toBe(200);
    const cookie = cookieFrom(created);
    expect(cookie).toContain("cypressbound_staff=");

    const { GET, POST: save } = await import("../src/app/api/setup/route");
    const loaded = await GET(new Request("http://127.0.0.1:43123/api/setup", { headers: headers({ cookie }) }));
    expect(loaded.status, await loaded.clone().text()).toBe(200);
    const body = await loaded.json() as { currentStep: number; finished: boolean };
    expect(body.currentStep).toBe(2);
    expect(body.finished).toBe(false);

    const saved = await save(new Request("http://127.0.0.1:43123/api/setup", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "details",
        displayName: "River Books",
        street: "12 River Road",
        unit: "Suite 2",
        city: "River City",
        region: "TX",
        postal: "78000",
        phone: "",
        email: "",
        slug: "river-books",
        look: "cypress",
      }),
    }));
    expect(saved.status, await saved.clone().text()).toBe(200);
    const store = await sqlOne<{ display_name: string; address: string }>(
      `select display_name, address from stores where slug = 'river-books'`,
    );
    expect(store?.display_name).toBe("River Books");
    expect(store?.address).toContain("12 River Road");

    const hours = await save(new Request("http://127.0.0.1:43123/api/setup", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "hours",
        timezone: "America/Chicago",
        taxRate: "8.25",
        week: defaultWeekHours(),
      }),
    }));
    expect(hours.status, await hours.clone().text()).toBe(200);
    const taxed = await sqlOne<{ tax_rate_bps: number; current_step: number }>(
      `select s.tax_rate_bps, p.current_step
         from stores s
         join store_setup_progress p on p.store_id = s.id
        where s.slug = 'river-books'`,
    );
    expect(taxed?.tax_rate_bps).toBe(825);
    expect(taxed?.current_step).toBe(4);

    const later = await save(new Request("http://127.0.0.1:43123/api/setup", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "finish-later", step: 4 }),
    }));
    expect(later.status, await later.clone().text()).toBe(200);
    const paused = await GET(new Request("http://127.0.0.1:43123/api/setup", { headers: headers({ cookie }) }));
    const pausedBody = await paused.json() as { savedForLater: boolean; currentStep: number };
    expect(pausedBody.savedForLater).toBe(true);
    expect(pausedBody.currentStep).toBe(4);
  });

  it("hides store setup from a clerk", async () => {
    const flagship = await restoreFlagshipOwner();
    process.env.CURSOR_APP_ID = "test-app";
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('setup-clerk@example.com', 'staff:setup-clerk', 'Setup Clerk', 'ACTIVE', $1, now())
       on conflict (email) do update set password_hash = excluded.password_hash, status = 'ACTIVE'`,
      [await hashPassword("setup-clerk-password")],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:setup-clerk', $1, 'CLERK', 'Setup Clerk', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'CLERK', access_status = 'ACTIVE'`,
      [flagship!.id],
    );
    const { POST } = await import("../src/app/api/auth/sign-in/route");
    const signed = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "setup-clerk@example.com", password: "setup-clerk-password" }),
    }));
    expect(signed.status, await signed.clone().text()).toBe(200);
    const { GET } = await import("../src/app/api/setup/route");
    const response = await GET(new Request("http://127.0.0.1:43123/api/setup", {
      headers: headers({ cookie: cookieFrom(signed) }),
    }));
    expect(response.status).toBe(403);
  });
});
