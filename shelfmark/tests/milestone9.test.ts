// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { signAccessToken } from "../src/lib/api-auth";
import { signStripePayload, verifyStripeSignature } from "../src/lib/billing-webhook";
import { entitlementsForPlan, loadEntitlements, requireCustomDomain, requireWhiteLabel, seatLimitReached } from "../src/lib/entitlements";
import { mutationGuard, requireSameOrigin } from "../src/lib/request-guard";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { provisionNewStore } from "../src/lib/tenant-provision";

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
    "016_m8_ai_pricing_reorder.sql",
    "017_m9_saas_onboarding_billing.sql",
  ]) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

afterEach(() => {
  clearTenantContext();
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.TRUST_PROXY;
});

describe("milestone 9 saas onboarding and billing", () => {
  it("forces row security on the four billing tables and hides another tenant", async () => {
    const db = await migratedDb();
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('store_subscriptions','store_onboarding_steps','billing_webhook_events','subscription_invoices')`,
    );
    expect(forced.rows).toHaveLength(4);
    expect(forced.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const flagship = await db.query<{ plan_tier: string; billing_status: string; white_label_enabled: boolean }>(
      `select s.plan_tier, s.billing_status, s.white_label_enabled
         from store_subscriptions s
         join stores st on st.id = s.store_id
        where st.slug = 'the-printed-page-ingram'`,
    );
    expect(flagship.rows[0]).toMatchObject({ plan_tier: "PRO", billing_status: "ACTIVE", white_label_enabled: true });

    const a = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-a-m9','A','A','A') returning id`,
    );
    const b = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-b-m9','B','B','B') returning id`,
    );
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit, white_label_enabled, custom_domain_enabled, billing_status)
       values ($1,'STANDARD',5,false,false,'ACTIVE'), ($2,'PRO',25,true,true,'ACTIVE')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into store_onboarding_steps (store_id, step_key, completed) values ($1,'store_profile',true), ($2,'store_profile',true)`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into billing_webhook_events (stripe_event_id, store_id, event_type, status, payload_summary)
       values ('evt_a',$1,'invoice.paid','PROCESSED','a'), ('evt_b',$2,'invoice.paid','PROCESSED','b')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into subscription_invoices (store_id, stripe_invoice_id, amount_cents, currency, status)
       values ($1,'in_a',1200,'usd','SANDBOX_RECORDED'), ($2,'in_b',4900,'usd','SANDBOX_RECORDED')`,
      [a.rows[0].id, b.rows[0].id],
    );

    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [b.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    for (const table of ["store_subscriptions", "store_onboarding_steps", "billing_webhook_events", "subscription_invoices"]) {
      const visible = await db.query(`select store_id from ${table}`);
      expect(visible.rows.every((row) => (row as { store_id: string }).store_id === b.rows[0].id)).toBe(true);
      expect(visible.rows.some((row) => (row as { store_id: string }).store_id === a.rows[0].id)).toBe(false);
    }
    await expect(db.query(
      `insert into subscription_invoices (store_id, stripe_invoice_id, amount_cents, currency, status)
       values ($1,'in_cross',100,'usd','SANDBOX_RECORDED')`,
      [a.rows[0].id],
    )).rejects.toThrow();
    await expect(db.query(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit) values ($1,'TRIAL',3)`,
      [a.rows[0].id],
    )).rejects.toThrow();
    await expect(db.query(
      `insert into store_onboarding_steps (store_id, step_key, completed) values ($1,'brand_theme',true)`,
      [a.rows[0].id],
    )).rejects.toThrow();
    await expect(db.query(
      `insert into billing_webhook_events (stripe_event_id, store_id, event_type, status)
       values ('evt_cross',$1,'invoice.paid','PROCESSED')`,
      [a.rows[0].id],
    )).rejects.toThrow();
    await db.close();
  });

  it("provisions a new bookstore tenant and still requires a verified owner path to claim flagship", async () => {
    await ensureStoreReady();
    const slug = `m9-shop-${Date.now()}`;
    const provisioned = await provisionNewStore({
      userSub: "user:m9-owner",
      displayName: "Hill Country Books",
      slug,
      address: "12 Main Street, Kerrville, TX 78028",
      sampleCatalog: true,
    });
    expect(provisioned.planTier).toBe("TRIAL");
    expect(provisioned.buybackRules).toBe(144);
    const membership = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      ["user:m9-owner", provisioned.store.id],
    );
    expect(membership?.role).toBe("OWNER");
    const subscription = await sqlOne<{ plan_tier: string; billing_status: string }>(
      `select plan_tier, billing_status from store_subscriptions where store_id = $1`,
      [provisioned.store.id],
    );
    expect(subscription).toMatchObject({ plan_tier: "TRIAL", billing_status: "TRIALING" });
    const rules = await sqlOne<{ n: string }>(`select count(*)::text as n from store_buyback_rules where store_id = $1`, [provisioned.store.id]);
    expect(rules?.n).toBe("144");
    const steps = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_onboarding_steps where store_id = $1 and completed = true`,
      [provisioned.store.id],
    );
    expect(steps?.n).toBe("5");
    const branding = await sqlOne<{ display_name: string }>(`select display_name from store_branding where store_id = $1`, [provisioned.store.id]);
    expect(branding?.display_name).toBe("Hill Country Books");

    const { canIdentityClaimFlagship } = await import("../src/lib/flagship-owners");
    expect(canIdentityClaimFlagship({
      email: "teammate@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "teammate@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "member",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "",
      kind: "key",
      appVisibility: "team",
      teamRole: "service",
    })).toBe(false);
  });

  it("enforces STANDARD versus PRO white-label, custom domain, and seat caps", async () => {
    expect(entitlementsForPlan("STANDARD").whiteLabelEnabled).toBe(false);
    expect(entitlementsForPlan("STANDARD").showPoweredByBadge).toBe(true);
    expect(entitlementsForPlan("STANDARD").seatLimit).toBe(5);
    expect(entitlementsForPlan("PRO").whiteLabelEnabled).toBe(true);
    expect(entitlementsForPlan("PRO").customDomainEnabled).toBe(true);
    expect(entitlementsForPlan("PRO").seatLimit).toBe(25);

    await ensureStoreReady();
    const standard = await provisionNewStore({
      userSub: "user:m9-standard",
      displayName: "Standard Shop",
      slug: `m9-standard-${Date.now()}`,
      address: "1 Standard St",
      sampleCatalog: false,
    });
    await sql(
      `update store_subscriptions
          set plan_tier = 'STANDARD', seat_limit = 5, white_label_enabled = false, custom_domain_enabled = false, billing_status = 'ACTIVE'
        where store_id = $1`,
      [standard.store.id],
    );
    const standardEntitlements = await loadEntitlements(standard.store.id);
    expect(standardEntitlements.whiteLabelEnabled).toBe(false);
    expect(standardEntitlements.showPoweredByBadge).toBe(true);
    expect((await requireWhiteLabel(standard.store.id))?.status).toBe(403);
    expect((await requireCustomDomain(standard.store.id))?.status).toBe(403);

    const pro = await provisionNewStore({
      userSub: "user:m9-pro",
      displayName: "Pro Shop",
      slug: `m9-pro-${Date.now()}`,
      address: "1 Pro St",
      sampleCatalog: false,
    });
    await sql(
      `update store_subscriptions
          set plan_tier = 'PRO', seat_limit = 25, white_label_enabled = true, custom_domain_enabled = true, billing_status = 'ACTIVE'
        where store_id = $1`,
      [pro.store.id],
    );
    const proEntitlements = await loadEntitlements(pro.store.id);
    expect(proEntitlements.whiteLabelEnabled).toBe(true);
    expect(proEntitlements.customDomainEnabled).toBe(true);
    expect(await requireWhiteLabel(pro.store.id)).toBeNull();
    expect(await requireCustomDomain(pro.store.id)).toBeNull();

    await sql(
      `insert into store_memberships (user_sub, store_id, role) values
        ('user:seat-2',$1,'CLERK'), ('user:seat-3',$1,'CLERK')`,
      [standard.store.id],
    );
    const afterSeats = await loadEntitlements(standard.store.id);
    expect(afterSeats.seatsUsed).toBe(3);
    await sql(
      `update store_subscriptions set seat_limit = 3 where store_id = $1`,
      [standard.store.id],
    );
    expect(seatLimitReached(await loadEntitlements(standard.store.id))).toBe(true);
  });

  it("verifies Stripe HMAC signatures and treats a duplicate event as already processed", async () => {
    const secret = "whsec_test_m9_sandbox";
    const body = JSON.stringify({
      id: "evt_m9_invoice_1",
      type: "invoice.paid",
      data: { object: { id: "in_m9_1", amount_paid: 0, currency: "usd", metadata: {} } },
    });
    const header = signStripePayload(secret, body);
    expect(verifyStripeSignature(secret, body, header).ok).toBe(true);
    expect(verifyStripeSignature(secret, body, "t=1,v1=deadbeef").ok).toBe(false);
    expect(verifyStripeSignature(secret, `${body} `, header).ok).toBe(false);

    process.env.STRIPE_WEBHOOK_SECRET = secret;
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/v1/webhooks/stripe/route");
    const first = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": header },
      body,
    }));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, already_processed: false, live_charges: false });

    const duplicate = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signStripePayload(secret, body) },
      body,
    }));
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({ ok: true, already_processed: true });

    const bad = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=nope" },
      body,
    }));
    expect(bad.status).toBe(403);
  });

  it("fails closed when the Stripe webhook secret is unset and leaves billing tables untouched", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    await ensureStoreReady();
    const before = {
      subscriptions: await sqlOne<{ n: string }>(`select count(*)::text as n from store_subscriptions`),
      invoices: await sqlOne<{ n: string }>(`select count(*)::text as n from subscription_invoices`),
      events: await sqlOne<{ n: string }>(`select count(*)::text as n from billing_webhook_events`),
    };
    const { POST } = await import("../src/app/api/v1/webhooks/stripe/route");
    const body = JSON.stringify({
      id: "evt_m9_unsigned",
      type: "invoice.paid",
      data: { object: { id: "in_m9_unsigned", amount_paid: 1200, currency: "usd", metadata: {} } },
    });
    const response = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body,
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "STRIPE_WEBHOOK_NOT_CONFIGURED" });
    expect(await sqlOne<{ n: string }>(`select count(*)::text as n from store_subscriptions`)).toEqual(before.subscriptions);
    expect(await sqlOne<{ n: string }>(`select count(*)::text as n from subscription_invoices`)).toEqual(before.invoices);
    expect(await sqlOne<{ n: string }>(`select count(*)::text as n from billing_webhook_events`)).toEqual(before.events);
    expect(await sqlOne(`select id from billing_webhook_events where stripe_event_id = 'evt_m9_unsigned'`)).toBeNull();
    expect(await sqlOne(`select id from subscription_invoices where stripe_invoice_id = 'in_m9_unsigned'`)).toBeNull();
  });

  it("rejects a signed webhook whose metadata.store_id is not a UUID", async () => {
    const secret = "whsec_test_m9_sandbox";
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    await ensureStoreReady();
    const body = JSON.stringify({
      id: "evt_m9_bad_store",
      type: "invoice.paid",
      data: { object: { id: "in_m9_bad_store", amount_paid: 0, currency: "usd", metadata: { store_id: "not-a-uuid" } } },
    });
    const { POST } = await import("../src/app/api/v1/webhooks/stripe/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signStripePayload(secret, body) },
      body,
    }));
    expect(response.status).toBe(400);
    expect(response.status).not.toBe(500);
    expect(await response.json()).toEqual({ error: "INVALID_STORE_ID" });
    expect(await sqlOne(`select id from billing_webhook_events where stripe_event_id = 'evt_m9_bad_store'`)).toBeNull();
    expect(await sqlOne(`select id from subscription_invoices where stripe_invoice_id = 'in_m9_bad_store'`)).toBeNull();
  });

  it("rejects spoofed X-Forwarded-Host and unverified Bearer CSRF bypasses", async () => {
    delete process.env.TRUST_PROXY;
    delete process.env.CYPRESSBOUND_TRUST_PROXY;
    delete process.env.CURSOR_APP_ID;
    delete process.env.VERCEL;
    const spoofed = await requireSameOrigin(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        host: "127.0.0.1:43123",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(spoofed).toBe(false);

    const unverified = await mutationGuard(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "127.0.0.1:43123",
        "x-cypressbound-csrf": "cypressbound",
        authorization: "Bearer not-a-real-token",
        cookie: "session=staff",
      },
      body: "{}",
    }));
    expect(unverified?.status).toBe(403);

    const token = await signAccessToken("user:dev", "sid-m9");
    const verified = await requireSameOrigin(new Request("http://127.0.0.1:43123/api/v1/staff/billing", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }));
    expect(verified).toBe(true);

    process.env.TRUST_PROXY = "true";
    const trusted = await requireSameOrigin(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: {
        origin: "https://books.example",
        host: "127.0.0.1:43123",
        "x-forwarded-host": "books.example",
        "x-forwarded-proto": "https",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(trusted).toBe(true);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
