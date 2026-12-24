// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sniffImage } from "../src/lib/avatar";
import { brandCssText, poweredByHref, showPoweredBy } from "../src/lib/branding";
import { safeHostname, txtRecordsContain, verificationToken } from "../src/lib/custom-domains";
import { logoImageHeaders, storeLogo } from "../src/lib/logo-store";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { isUuid } from "../src/lib/http";
import nextConfig from "../next.config";
import { contrastRatio, evaluateThemeContrast } from "../src/lib/theme-contrast";
import { embedOrigin } from "../src/lib/embed-origin";

async function migratedDb() {
  const db = new PGlite();
  for (const file of [
    "001_init.sql",
    "002_online_price_and_images.sql",
    "003_crm_chat_loyalty_fundraiser.sql",
    "004_release_gate_m2.sql",
    "005_flagship_public_email.sql",
    "006_widget_key_plain.sql",
    "007_m3_square_sync_and_api.sql",
    "008_m4_customer_portal.sql",
    "009_m4_app_role_grants.sql",
    "010_m5_website_social_embeds.sql",
    "011_m5_channel_rls_writes.sql",
    "012_m6_white_label.sql",
    "013_m7_store_cutover_and_exports.sql",
    "014_m7_scan_idempotency_and_quarantine_scope.sql",
    "015_public_rate_limits.sql",
  ]) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

describe("milestone 6 white-label branding", () => {
  it("keeps flagship Printed Page colors, STANDARD plan, and coffee bar closed", async () => {
    await ensureStoreReady();
    const row = await sqlOne<{
      display_name: string;
      primary_hex: string;
      accent_hex: string;
      surface_hex: string;
      ink_hex: string;
      white_label_tier: string;
      hide_powered_by: boolean;
      address: string;
      public_email: string;
      coffee_bar_live: boolean;
    }>(
      `select b.display_name, b.primary_hex, b.accent_hex, b.surface_hex, b.ink_hex, b.white_label_tier, b.hide_powered_by,
              s.address, s.public_email, s.coffee_bar_live
         from store_branding b
         join stores s on s.id = b.store_id
        where s.slug = 'the-printed-page-ingram'`,
    );
    expect(row).toMatchObject({
      display_name: "The Printed Page",
      primary_hex: "#173B2D",
      accent_hex: "#C59B27",
      surface_hex: "#F6F2E8",
      ink_hex: "#18221D",
      white_label_tier: "STANDARD",
      hide_powered_by: false,
      address: "610 Highway 39, Unit B, Ingram, TX 78025",
      public_email: "info@theprintedpage-ingram.com",
      coffee_bar_live: false,
    });
  });

  it("enforces WCAG 2.1 AA contrast for ink on surface and auto button text", () => {
    const defaults = evaluateThemeContrast({ primary_hex: "#173B2D", surface_hex: "#F6F2E8", ink_hex: "#18221D" });
    expect(defaults.inkOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(defaults.buttonOnPrimary).toBeGreaterThanOrEqual(4.5);
    expect(defaults.passes).toBe(true);
    expect(contrastRatio("#18221D", "#F6F2E8")).toBeGreaterThanOrEqual(4.5);
    const weak = evaluateThemeContrast({ primary_hex: "#F6F2E8", surface_hex: "#F6F2E8", ink_hex: "#F6F2E8" });
    expect(weak.passes).toBe(false);
  });

  it("shows the STANDARD referral pill and lets PRO hide it", () => {
    expect(showPoweredBy({ white_label_tier: "STANDARD", hide_powered_by: false })).toBe(true);
    expect(showPoweredBy({ white_label_tier: "STANDARD", hide_powered_by: true })).toBe(true);
    expect(showPoweredBy({ white_label_tier: "PRO", hide_powered_by: true })).toBe(false);
    expect(poweredByHref("the-printed-page-ingram")).toBe("https://cypressbound.com?ref=the-printed-page-ingram");
  });

  it("rejects STANDARD hide_powered_by at the database check", async () => {
    const db = await migratedDb();
    const store = await db.query<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await expect(
      db.query(`update store_branding set hide_powered_by = true where store_id = $1`, [store.rows[0].id]),
    ).rejects.toThrow();
    await db.query(`update store_branding set white_label_tier = 'PRO', hide_powered_by = true where store_id = $1`, [store.rows[0].id]);
    const row = await db.query<{ hide_powered_by: boolean }>(`select hide_powered_by from store_branding where store_id = $1`, [store.rows[0].id]);
    expect(row.rows[0].hide_powered_by).toBe(true);
    await db.close();
  });

  it("accepts PNG JPEG and WebP logos and rejects SVG or HTML bytes", async () => {
    const png = await sharp({ create: { width: 32, height: 16, channels: 3, background: "#173B2D" } }).png().toBuffer();
    expect(sniffImage(png)).toBe("image/png");
    const stored = await storeLogo(png);
    expect(stored.contentType).toBe("image/png");
    expect(stored.key).toMatch(/^[0-9a-f-]{36}\.png$/);
    await expect(storeLogo(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).rejects.toThrow(/JPEG, PNG, or WebP/);
    await expect(storeLogo(Buffer.from("<html><body>nope</body></html>"))).rejects.toThrow(/JPEG, PNG, or WebP/);
  });

  it("propagates CSS custom properties for the five branded surfaces", () => {
    const css = brandCssText({ primary_hex: "#173B2D", accent_hex: "#C59B27", surface_hex: "#F6F2E8", ink_hex: "#18221D" });
    expect(css).toContain("--cb-brand-primary:#173B2D");
    expect(css).toContain("--cb-brand-accent:#C59B27");
    expect(css).toContain("--cb-brand-surface:#F6F2E8");
    expect(css).toContain("--cb-brand-ink:#18221D");
  });

  it("isolates branding rows across tenants under FORCE RLS", async () => {
    const db = await migratedDb();
    const a = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('store-a','A','A','A') returning id`);
    const b = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('store-b','B','B','B') returning id`);
    await db.query(
      `insert into store_branding (store_id, display_name) values ($1,'Alpha Shop'), ($2,'Beta Shop')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(`insert into store_memberships (user_sub, store_id, role) values ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER')`, [a.rows[0].id, b.rows[0].id]);
    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [a.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:a', false)`);
    const visible = await db.query<{ display_name: string }>(`select display_name from store_branding order by display_name`);
    expect(visible.rows.map((row) => row.display_name)).toEqual(["Alpha Shop"]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    const hidden = await db.query<{ display_name: string }>(`select display_name from store_branding`);
    expect(hidden.rows).toEqual([]);
    await db.close();
  });

  it("forces row security on branding and custom domain tables", async () => {
    const db = await migratedDb();
    const rows = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select relname, relforcerowsecurity, relrowsecurity from pg_class where relname in ('store_branding','store_custom_domains')`,
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.every((row) => row.relforcerowsecurity && row.relrowsecurity)).toBe(true);
    const view = await db.query<{ relname: string }>(`select relname from pg_class where relname = 'v_public_store_branding'`);
    expect(view.rows[0]?.relname).toBe("v_public_store_branding");
    await db.close();
  });

  it("accepts RFC-safe hostnames and matching DNS TXT tokens", () => {
    expect(safeHostname("Shop.Example.COM")).toBe("shop.example.com");
    expect(safeHostname("localhost")).toBeNull();
    expect(safeHostname("not a host")).toBeNull();
    expect(safeHostname("127.0.0.1")).toBeNull();
    expect(safeHostname("192.168.1.1")).toBeNull();
    expect(safeHostname("::1")).toBeNull();
    expect(safeHostname("[::1]")).toBeNull();
    expect(safeHostname("books.internal")).toBeNull();
    expect(safeHostname("shop.localhost")).toBeNull();
    const token = verificationToken();
    expect(token.startsWith("cypressbound-verify=")).toBe(true);
    expect(txtRecordsContain([["cypressbound-verify=", token.slice("cypressbound-verify=".length)]], token)).toBe(true);
    expect(txtRecordsContain([["other"]], token)).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
  });

  it("serves logos with a locked-down CSP and nosniff, including the Next header rule", async () => {
    expect(logoImageHeaders["content-security-policy"]).toContain("default-src 'none'");
    expect(logoImageHeaders["x-content-type-options"]).toBe("nosniff");
    const rules = await nextConfig.headers?.();
    const logoRule = rules?.find((rule) => rule.source === "/api/public/:storeSlug/logo");
    const catchAll = rules?.find((rule) => rule.source.includes("(?!widget/)"));
    expect(logoRule?.headers).toEqual(expect.arrayContaining([
      { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ]));
    expect(catchAll?.source).toContain("api/public/");
    expect(catchAll?.source).toContain("/logo");

    await ensureStoreReady();
    const { GET } = await import("../src/app/api/public/[storeSlug]/logo/route");
    const response = await GET(new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/logo"), {
      params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }),
    });
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rejects an owner self-upgrade to PRO and malformed custom domain ids", async () => {
    await ensureStoreReady();
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, ["user:dev"]);
    if (!member) {
      const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }

    const { PUT } = await import("../src/app/api/v1/staff/branding/route");
    const upgrade = await PUT(new Request("http://127.0.0.1:43123/api/v1/staff/branding?store=the-printed-page-ingram", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ white_label_tier: "PRO" }),
    }));
    expect(upgrade.status).toBe(403);
    expect(await upgrade.json()).toMatchObject({ code: "PLAN_TIER_READ_ONLY" });
    const planUpgrade = await PUT(new Request("http://127.0.0.1:43123/api/v1/staff/branding?store=the-printed-page-ingram", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ plan_tier: "PRO" }),
    }));
    expect(planUpgrade.status).toBe(403);
    const tier = await sqlOne<{ white_label_tier: string }>(
      `select b.white_label_tier from store_branding b join stores s on s.id = b.store_id where s.slug = 'the-printed-page-ingram'`,
    );
    expect(tier?.white_label_tier).toBe("STANDARD");

    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(`update store_branding set white_label_tier = 'PRO' where store_id = $1`, [flagship!.id]);
    try {
      const { DELETE, POST } = await import("../src/app/api/v1/staff/domains/route");
      const malformed = await DELETE(new Request("http://127.0.0.1:43123/api/v1/staff/domains?store=the-printed-page-ingram", {
        method: "DELETE",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ id: "not-a-uuid" }),
      }));
      expect(malformed.status).toBe(400);
      const ipHost = await POST(new Request("http://127.0.0.1:43123/api/v1/staff/domains?store=the-printed-page-ingram", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ hostname: "127.0.0.1" }),
      }));
      expect(ipHost.status).toBe(400);
      const loopback = await POST(new Request("http://127.0.0.1:43123/api/v1/staff/domains?store=the-printed-page-ingram", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ hostname: "::1" }),
      }));
      expect(loopback.status).toBe(400);
    } finally {
      await sql(`update store_branding set white_label_tier = 'STANDARD', hide_powered_by = false where store_id = $1`, [flagship!.id]);
    }
  });

  it("uses https for deployed embed origins instead of a loopback host", () => {
    const origin = embedOrigin(new Request("https://books.example/api/embed-studio", {
      headers: { host: "books.example", "x-forwarded-proto": "https", "x-forwarded-host": "books.example" },
    }));
    expect(origin).toBe("https://books.example");
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
