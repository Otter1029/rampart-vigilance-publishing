// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne, sqlOnePrivileged } from "../src/lib/db";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { ensureOwnerStaffAccount } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";

const lead = {
  store_name: "Hill Country Books",
  owner_contact_name: "Alex Reader",
  email: "alex@example.com",
  phone: "8305550100",
  city_state: "Kerrville, TX",
  website_socials: "https://example.com",
  current_pos_inventory: "Square",
  approx_title_count: "Under 2,500",
  plan_interest: "$49/mo",
  notes: "Looking for a calm counter.",
  website_hp: "",
};

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete process.env.ENTITY1_INTAKE_EXEC_URL;
  clearTenantContext();
  await sql(`reset role`).catch(() => undefined);
  await resetPersistedRateLimits();
});

describe("interested bookstore sign-up", () => {
  it("keeps bookstore sign-ups behind forced row security", async () => {
    await ensureStoreReady();
    const table = await sqlOne<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relrowsecurity, relforcerowsecurity from pg_class where relname = 'store_interest_leads'`,
    );
    expect(table).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it("rejects an incomplete sign-up and ignores a filled honeypot", async () => {
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/public/store-leads/route");
    const before = await sqlOne<{ n: string }>(`select count(*)::text as n from store_interest_leads`);
    const missing = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.80" },
      body: JSON.stringify({ ...lead, email: "not-an-email" }),
    }));
    expect(missing.status).toBe(400);

    const trapped = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.81" },
      body: JSON.stringify({ ...lead, website_hp: "https://spam.example" }),
    }));
    expect(trapped.status).toBe(200);
    expect(await trapped.json()).toEqual({ ok: true, ignored: true });
    const after = await sqlOne<{ n: string }>(`select count(*)::text as n from store_interest_leads`);
    expect(after?.n).toBe(before?.n);
  });

  it("saves a valid sign-up and keeps it when the sheet sync fails", async () => {
    await ensureStoreReady();
    vi.stubEnv("NODE_ENV", "production");
    process.env.ENTITY1_INTAKE_EXEC_URL = "https://example.test/intake";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 502 })));
    try {
      const { POST } = await import("../src/app/api/public/store-leads/route");
      const response = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.82" },
        body: JSON.stringify(lead),
      }));
      expect(response.status).toBe(200);
      const body = await response.json() as { ok: boolean; ref_id: string; synced_to_sheet: boolean };
      expect(body.ok).toBe(true);
      expect(body.synced_to_sheet).toBe(false);
      expect(body.ref_id).toMatch(/^CB-SIGNUP-/);
      const saved = await sqlOnePrivileged<{ email: string; sheet_sync_status: string; plan_interest: string }>(
        `select email, sheet_sync_status, plan_interest from store_interest_leads where ref_id = $1`,
        [body.ref_id],
      );
      expect(saved).toMatchObject({ email: "alex@example.com", sheet_sync_status: "failed", plan_interest: "$49/mo" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("marks a sign-up synced when the sheet accepts it", async () => {
    await ensureStoreReady();
    vi.stubEnv("NODE_ENV", "production");
    process.env.ENTITY1_INTAKE_EXEC_URL = "https://example.test/intake";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, id: "sheet-1", ref_id: "CB-SIGNUP-SHEET", tab: "Leads" })));
    try {
      const { POST } = await import("../src/app/api/public/store-leads/route");
      const response = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.83" },
        body: JSON.stringify({ ...lead, email: "sheet@example.com", plan_interest: "$499/yr" }),
      }));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, ref_id: "CB-SIGNUP-SHEET", synced_to_sheet: true });
      const saved = await sqlOnePrivileged<{ sheet_sync_status: string; sheet_ref_id: string }>(
        `select sheet_sync_status, sheet_ref_id from store_interest_leads where email = $1`,
        ["sheet@example.com"],
      );
      expect(saved).toEqual({ sheet_sync_status: "synced", sheet_ref_id: "CB-SIGNUP-SHEET" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("records a branding add-on in the saved note and the sheet payload", async () => {
    await ensureStoreReady();
    vi.stubEnv("NODE_ENV", "production");
    process.env.ENTITY1_INTAKE_EXEC_URL = "https://example.test/intake";
    const fetchMock = vi.fn(async () => Response.json({ ok: true, ref_id: "CB-SIGNUP-BRAND" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { POST } = await import("../src/app/api/public/store-leads/route");
      const response = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.85" },
        body: JSON.stringify({
          ...lead,
          email: "branding@example.com",
          branding_services: true,
        }),
      }));
      expect(response.status).toBe(200);
      const saved = await sqlOnePrivileged<{ notes: string }>(
        `select notes from store_interest_leads where email = $1`,
        ["branding@example.com"],
      );
      expect(saved?.notes).toContain("[Add-on requested: RVP Branding & Storefront Design Services]");
      const forwardedInit = (fetchMock.mock.calls as unknown as Array<[unknown, RequestInit?]>)[0]?.[1];
      const forwarded = JSON.parse(String(forwardedInit?.body || "{}")) as {
        branding_services?: boolean;
        notes?: string;
      };
      expect(forwarded.branding_services).toBe(true);
      expect(forwarded.notes).toContain("[Add-on requested: RVP Branding & Storefront Design Services]");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the owner sign-up list closed when nobody is signed in", async () => {
    await ensureStoreReady();
    process.env.CURSOR_APP_ID = "test-app";
    try {
      const { GET } = await import("../src/app/api/staff/store-leads/route");
      const response = await GET(new Request("http://127.0.0.1:43123/api/staff/store-leads"));
      expect(response.status).toBe(401);
    } finally {
      delete process.env.CURSOR_APP_ID;
    }
  });

  it("lets the flagship owner export saved bookstore sign-ups", async () => {
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('user:dev', $1, 'OWNER', 'Dev Viewer', 'ACTIVE')
       on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
      [flagship!.id],
    );
    await ensureOwnerStaffAccount();
    const { POST } = await import("../src/app/api/public/store-leads/route");
    const saved = await POST(new Request("http://127.0.0.1:43123/api/public/store-leads", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.84" },
      body: JSON.stringify({ ...lead, email: "owner-export@example.com" }),
    }));
    expect(saved.status).toBe(200);
    const { GET } = await import("../src/app/api/staff/store-leads/route");
    const listed = await GET(new Request("http://127.0.0.1:43123/api/staff/store-leads?store=the-printed-page-ingram"));
    expect(listed.status, await listed.clone().text()).toBe(200);
    const body = await listed.json() as { leads: Array<{ email: string; ref_id: string }> };
    expect(body.leads.some((row) => row.email === "owner-export@example.com")).toBe(true);
    const csv = await GET(new Request("http://127.0.0.1:43123/api/staff/store-leads?store=the-printed-page-ingram&format=csv"));
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
    expect(await csv.text()).toContain("owner-export@example.com");
  });
});
