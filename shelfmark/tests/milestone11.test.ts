// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { platformFeeCents } from "../src/lib/payments/adapter";
import { renderQboCsv, renderXeroCsv } from "../src/lib/accounting-export";
import { csvEscape } from "../src/lib/money";
import { signStripePayload } from "../src/lib/billing-webhook";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

const MIGRATIONS = [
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
  "018_m10_mobile_pwa_multi_location.sql",
  "019_m10_organization_stores_write_tighten.sql",
  "020_m11_payments_accounting.sql",
  "021_m11_audit_webhook_target.sql",
];

async function migratedDb() {
  const db = new PGlite();
  for (const file of MIGRATIONS) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  await db.exec(await readFile("migrations/020_m11_payments_accounting.sql", "utf8"));
  return db;
}

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function ensureDevOwner() {
  await ensureStoreReady();
  clearTenantContext();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  expect(flagship).toBeTruthy();
  const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
  if (!member) {
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", flagship!.id, "Dev Viewer"],
    );
  }
  return flagship!;
}

afterEach(async () => {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(
    `update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`,
    [flagship.id],
  );
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
});

describe("milestone 11 payments, gift cards, and accounting", () => {
  it("forces row security on the six payment tables and hides another tenant", async () => {
    const db = await migratedDb();
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('store_payment_providers','payment_transactions','gift_cards','gift_card_ledger','accounting_account_maps','accounting_export_runs')`,
    );
    expect(forced.rows).toHaveLength(6);
    expect(forced.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const a = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-a-m11','A','A','A') returning id`,
    );
    const b = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-b-m11','B','B','B') returning id`,
    );
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into store_payment_providers (store_id, provider, is_default) values ($1,'SQUARE',true), ($2,'EXTERNAL_TERMINAL',true)`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into payment_transactions (store_id, order_ref, idempotency_key, provider, subtotal_cents, tax_cents, total_cents, status)
       values ($1,'SALE-A','a-1','CASH',1000,0,1000,'CAPTURED'), ($2,'SALE-B','b-1','CASH',500,0,500,'CAPTURED')`,
      [a.rows[0].id, b.rows[0].id],
    );
    const cardA = await db.query<{ id: string }>(
      `insert into gift_cards (store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents, status)
       values ($1,'DIGITAL','hash-a','AAAA',2500,2500,'ACTIVE') returning id`,
      [a.rows[0].id],
    );
    const cardB = await db.query<{ id: string }>(
      `insert into gift_cards (store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents, status)
       values ($1,'DIGITAL','hash-b','BBBB',1500,1500,'ACTIVE') returning id`,
      [b.rows[0].id],
    );
    await db.query(
      `insert into gift_card_ledger (store_id, gift_card_id, event_type, delta_cents, balance_after_cents, idempotency_key)
       values ($1,$2,'ISSUE',2500,2500,'issue-a'), ($3,$4,'ISSUE',1500,1500,'issue-b')`,
      [a.rows[0].id, cardA.rows[0].id, b.rows[0].id, cardB.rows[0].id],
    );
    await db.query(`insert into accounting_account_maps (store_id) values ($1), ($2)`, [a.rows[0].id, b.rows[0].id]);
    await db.query(
      `insert into accounting_export_runs (store_id, target_system, period_start, period_end, journal_line_count, total_debits_cents, total_credits_cents)
       values ($1,'QBO','2026-12-01','2026-12-01',2,1000,1000), ($2,'XERO','2026-12-01','2026-12-01',2,500,500)`,
      [a.rows[0].id, b.rows[0].id],
    );

    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [b.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);

    const providers = await db.query<{ store_id: string }>(`select store_id from store_payment_providers`);
    expect(providers.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);
    const payments = await db.query<{ store_id: string }>(`select store_id from payment_transactions`);
    expect(payments.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);
    const cards = await db.query<{ store_id: string }>(`select store_id from gift_cards`);
    expect(cards.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);
    const ledger = await db.query<{ store_id: string }>(`select store_id from gift_card_ledger`);
    expect(ledger.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);
    const maps = await db.query<{ store_id: string }>(`select store_id from accounting_account_maps`);
    expect(maps.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);
    const runs = await db.query<{ store_id: string }>(`select store_id from accounting_export_runs`);
    expect(runs.rows.every((row) => row.store_id === b.rows[0].id)).toBe(true);

    await expect(db.query(
      `insert into gift_cards (store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents)
       values ($1,'DIGITAL','hash-bleed','ZZZZ',1000,1000)`,
      [a.rows[0].id],
    )).rejects.toThrow();
    await db.close();
  });

  it("issues hashed gift cards, never stores the raw code, and stops concurrent double-spend", async () => {
    const flagship = await ensureDevOwner();
    const { POST: issue } = await import("../src/app/api/v1/staff/gift-cards/route");
    const { POST: redeem } = await import("../src/app/api/v1/staff/gift-cards/redeem/route");
    const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({ card_type: "DIGITAL", amount_cents: 1000, idempotency_key: "m11-issue-1" }),
    }));
    expect(issued.status).toBe(200);
    const issuedBody = await issued.json() as { code: string; gift_card: { code_last4: string; current_balance_cents: number } };
    expect(issuedBody.code).toMatch(/^CB-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(issuedBody.gift_card.current_balance_cents).toBe(1000);

    clearTenantContext();
    const stored = await sqlOne<{ code_hash: string; code_last4: string }>(
      `select code_hash, code_last4 from gift_cards where store_id = $1 and code_last4 = $2`,
      [flagship.id, issuedBody.gift_card.code_last4],
    );
    expect(stored?.code_hash).toBeTruthy();
    expect(stored?.code_hash).not.toContain(issuedBody.code.replace(/-/g, ""));
    const rawHits = await sqlOne<{ n: string }>(
      `select count(*)::text as n from gift_cards where store_id = $1 and (code_hash = $2 or recipient_name = $2 or recipient_email = $2)`,
      [flagship.id, issuedBody.code],
    );
    expect(rawHits?.n).toBe("0");

    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => redeem(
      new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/redeem?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code: issuedBody.code, amount_cents: 600, idempotency_key: `m11-race-${index}` }),
      }),
    )));
    const ok = results.filter((response) => response.status === 200).length;
    const conflict = results.filter((response) => response.status === 409).length;
    expect(ok).toBe(1);
    expect(conflict).toBe(7);
    clearTenantContext();
    const after = await sqlOne<{ current_balance_cents: number }>(
      `select current_balance_cents from gift_cards where store_id = $1 and code_last4 = $2`,
      [flagship.id, issuedBody.gift_card.code_last4],
    );
    expect(after?.current_balance_cents).toBe(400);
  });

  it("captures split-tender checkout, Stripe sandbox fees, Square regression, and balanced QBO/Xero exports", async () => {
    await ensureDevOwner();
    const { PUT: saveProviders } = await import("../src/app/api/v1/staff/payments/providers/route");
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const { POST: issue } = await import("../src/app/api/v1/staff/gift-cards/route");
    const { GET: exportJournal } = await import("../src/app/api/v1/staff/accounting/export/route");
    const { POST: connectWebhook } = await import("../src/app/api/v1/webhooks/stripe-connect/route");

    const live = await saveProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram", {
      method: "PUT",
      headers: originHeaders(),
      body: JSON.stringify({ provider: "STRIPE_CONNECT", mode: "LIVE" }),
    }));
    expect(live.status).toBe(409);

    const feeSave = await saveProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram", {
      method: "PUT",
      headers: originHeaders(),
      body: JSON.stringify({ provider: "STRIPE_CONNECT", is_default: true, platform_fee_bps: 250, platform_fee_fixed_cts: 30 }),
    }));
    expect(feeSave.status).toBe(200);
    expect(platformFeeCents(2000, 250, 30)).toBe(80);

    const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({ card_type: "PHYSICAL", amount_cents: 1500, code: "CB-PHYS-CARD-0001", idempotency_key: "m11-issue-phys" }),
    }));
    expect(issued.status).toBe(200);
    const giftCode = (await issued.json() as { code: string }).code;

    const split = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-split-1",
        order_ref: "SALE-SPLIT-1",
        subtotal_cents: 1800,
        tax_cents: 149,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 1800 }],
        tenders: [
          { provider: "GIFT_CARD", amount_cents: 1000, gift_card_code: giftCode },
          { provider: "EXTERNAL_TERMINAL", amount_cents: 949, external_auth_code: "AUTH99" },
        ],
      }),
    }));
    expect(split.status).toBe(200);

    const stripe = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-stripe-1",
        order_ref: "SALE-STRIPE-1",
        subtotal_cents: 2000,
        tax_cents: 165,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 2000 }],
        tenders: [{ provider: "STRIPE_CONNECT", amount_cents: 2165 }],
      }),
    }));
    expect(stripe.status).toBe(200);
    const stripeBody = await stripe.json() as { transactions: Array<{ platform_fee_cents: number; provider_payment_id: string }> };
    expect(stripeBody.transactions[0]?.platform_fee_cents).toBe(84);
    expect(stripeBody.transactions[0]?.provider_payment_id).toContain("sandbox");

    const square = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-square-1",
        order_ref: "SALE-SQUARE-1",
        subtotal_cents: 1200,
        tax_cents: 99,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 1200 }],
        tenders: [{ provider: "SQUARE", amount_cents: 1299 }],
      }),
    }));
    expect(square.status).toBe(200);

    const today = new Date().toISOString().slice(0, 10);
    const qbo = await exportJournal(new Request(`http://127.0.0.1:43123/api/v1/staff/accounting/export?store=the-printed-page-ingram&system=QBO&start=${today}&end=${today}`));
    expect(qbo.status).toBe(200);
    const qboCsv = await qbo.text();
    expect(qboCsv.startsWith("Journal No.,Journal Date,Account Name,Journal/Description,Debits,Credits,Name")).toBe(true);

    const xero = await exportJournal(new Request(`http://127.0.0.1:43123/api/v1/staff/accounting/export?store=the-printed-page-ingram&system=XERO&start=${today}&end=${today}&preview=1`));
    expect(xero.status).toBe(200);
    const preview = await xero.json() as { balanced: boolean; total_debits_cents: number; total_credits_cents: number };
    expect(preview.balanced).toBe(true);
    expect(preview.total_debits_cents).toBe(preview.total_credits_cents);
    expect(preview.total_debits_cents).toBeGreaterThan(0);

    const injected = renderQboCsv(
      [{ account: "=CMD()", debit_cents: 100, credit_cents: 0, description: "+1+1", name: "@SUM(A1)" }],
      "CB-1",
      today,
    );
    expect(injected).toContain(csvEscape("=CMD()"));
    expect(injected).toContain("'=CMD()");
    expect(renderXeroCsv(
      [{ account: "4000 Book & Retail Sales", debit_cents: 0, credit_cents: 100, description: "-2+3", name: "X" }],
      "Narration",
      today,
    )).toContain("'-2+3");

    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect_test";
    const payload = JSON.stringify({ id: "evt_connect_1", type: "payment_intent.succeeded", data: { object: { id: stripeBody.transactions[0]?.provider_payment_id } } });
    const unsigned = await connectWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe-connect", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: payload,
    }));
    expect(unsigned.status).toBe(403);
    const signed = await connectWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe-connect", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signStripePayload("whsec_connect_test", payload) },
      body: payload,
    }));
    expect(signed.status).toBe(200);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
