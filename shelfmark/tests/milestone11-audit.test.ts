// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { signStripePayload } from "../src/lib/billing-webhook";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";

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

async function asAppRole<T>(fn: () => Promise<T>): Promise<T> {
  await sql(`set role cypressbound_app`);
  try {
    return await fn();
  } finally {
    await sql(`reset role`).catch(() => undefined);
  }
}

function leakText(value: string): boolean {
  return /42501|23505|22P02|gift_card_ledger_store_id_idempotency_key|invalid input syntax for type uuid|row-level security/i.test(value);
}

afterEach(async () => {
  clearTenantContext();
  await sql(`reset role`).catch(() => undefined);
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

describe("milestone 11 audit fixes", () => {
  it("keeps tenant context across awaits and runs M11 staff routes as cypressbound_app", async () => {
    const flagship = await ensureDevOwner();
    const role = await runWithTenant(
      { userSub: "user:dev", storeId: flagship.id, role: "OWNER" },
      async () => {
        await Promise.resolve();
        return sqlOne<{ current_user: string; store_id: string; role_name: string }>(
          `select current_user, current_setting('app.current_store_id', true) as store_id,
                  current_setting('app.current_role', true) as role_name`,
        );
      },
    );
    expect(role?.current_user).toBe("cypressbound_app");
    expect(role?.store_id).toBe(flagship.id);
    expect(role?.role_name).toBe("OWNER");

    const { GET: getProviders, PUT: saveProviders } = await import("../src/app/api/v1/staff/payments/providers/route");
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const { POST: refund } = await import("../src/app/api/v1/staff/payments/[id]/refund/route");
    const { POST: connectionToken } = await import("../src/app/api/v1/staff/payments/stripe/connection-token/route");
    const { POST: issue } = await import("../src/app/api/v1/staff/gift-cards/route");
    const { POST: lookup } = await import("../src/app/api/v1/staff/gift-cards/lookup/route");
    const { POST: redeem } = await import("../src/app/api/v1/staff/gift-cards/redeem/route");
    const { POST: reload } = await import("../src/app/api/v1/staff/gift-cards/reload/route");
    const { POST: voidCard } = await import("../src/app/api/v1/staff/gift-cards/void/route");
    const { GET: getMap, PUT: saveMap } = await import("../src/app/api/v1/staff/accounting/map/route");
    const { GET: exportJournal } = await import("../src/app/api/v1/staff/accounting/export/route");

    await asAppRole(async () => {
      const providers = await getProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram"));
      expect(providers.status).toBe(200);

      const saved = await saveProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram", {
        method: "PUT",
        headers: originHeaders(),
        body: JSON.stringify({ provider: "SQUARE", is_default: true }),
      }));
      expect(saved.status).toBe(200);

      const token = await connectionToken(new Request("http://127.0.0.1:43123/api/v1/staff/payments/stripe/connection-token?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({}),
      }));
      expect(token.status).toBe(200);

      const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ card_type: "DIGITAL", amount_cents: 2000, idempotency_key: "m11-audit-issue" }),
      }));
      expect(issued.status).toBe(200);
      const issuedBody = await issued.json() as { code: string };

      const looked = await lookup(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/lookup?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code: issuedBody.code }),
      }));
      expect(looked.status).toBe(200);

      const redeemed = await redeem(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/redeem?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code: issuedBody.code, amount_cents: 250, idempotency_key: "m11-audit-redeem" }),
      }));
      expect(redeemed.status).toBe(200);

      const reloaded = await reload(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/reload?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code: issuedBody.code, amount_cents: 100, idempotency_key: "m11-audit-reload" }),
      }));
      expect(reloaded.status).toBe(200);

      const sale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({
          idempotency_key: "m11-audit-cash",
          subtotal_cents: 500,
          tax_cents: 41,
          items: [{ title: "Counter sale", qty: 1, unit_price_cents: 500 }],
          tenders: [{ provider: "CASH", amount_cents: 541 }],
        }),
      }));
      expect(sale.status).toBe(200);
      const saleBody = await sale.json() as { transactions: Array<{ id: string }> };

      const refunded = await refund(
        new Request(`http://127.0.0.1:43123/api/v1/staff/payments/${saleBody.transactions[0]?.id}/refund?store=the-printed-page-ingram`, {
          method: "POST",
          headers: originHeaders(),
          body: JSON.stringify({ amount_cents: 541, idempotency_key: "m11-audit-refund" }),
        }),
        { params: Promise.resolve({ id: saleBody.transactions[0]!.id }) },
      );
      expect(refunded.status).toBe(200);

      const voidIssued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ card_type: "DIGITAL", amount_cents: 800, idempotency_key: "m11-audit-void-issue" }),
      }));
      const voidCode = (await voidIssued.json() as { code: string }).code;
      const voided = await voidCard(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/void?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code: voidCode, idempotency_key: "m11-audit-void" }),
      }));
      expect(voided.status).toBe(200);

      const map = await getMap(new Request("http://127.0.0.1:43123/api/v1/staff/accounting/map?store=the-printed-page-ingram"));
      expect(map.status).toBe(200);
      const mapped = await saveMap(new Request("http://127.0.0.1:43123/api/v1/staff/accounting/map?store=the-printed-page-ingram", {
        method: "PUT",
        headers: originHeaders(),
        body: JSON.stringify({ sales_revenue_acct: "4000 Book & Retail Sales" }),
      }));
      expect(mapped.status).toBe(200);

      const today = new Date().toISOString().slice(0, 10);
      const exported = await exportJournal(new Request(`http://127.0.0.1:43123/api/v1/staff/accounting/export?store=the-printed-page-ingram&system=QBO&start=${today}&end=${today}&preview=1`));
      expect(exported.status).toBe(200);
    });
  });

  it("lets a CLERK checkout without writing owner-only payment provider rows", async () => {
    const flagship = await ensureDevOwner();
    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship.id]);
    const clerkItem = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1, 'book_new', $2, 'Clerk Checkout Book', 2, 700, 'NEW')
       returning id`,
      [flagship.id, `CLERK-CHECKOUT-${Date.now()}`],
    );
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");

    await asAppRole(async () => {
      const sale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({
          idempotency_key: "m11-audit-clerk-checkout",
          subtotal_cents: 700,
          tax_cents: 58,
          items: [{ catalog_item_id: clerkItem!.id, qty: 1 }],
          tenders: [{ provider: "CASH", amount_cents: 758 }],
        }),
      }));
      const text = await sale.text();
      expect(sale.status).toBe(200);
      expect(leakText(text)).toBe(false);
    });
  });

  it("replays eight parallel identical gift-card redemptions without leaking constraint errors", async () => {
    await ensureDevOwner();
    const { POST: issue } = await import("../src/app/api/v1/staff/gift-cards/route");
    const { POST: redeem } = await import("../src/app/api/v1/staff/gift-cards/redeem/route");
    const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({ card_type: "DIGITAL", amount_cents: 1000, idempotency_key: "m11-audit-race-issue" }),
    }));
    expect(issued.status).toBe(200);
    const code = (await issued.json() as { code: string }).code;

    const results = await Promise.all(Array.from({ length: 8 }, () => redeem(
      new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards/redeem?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ code, amount_cents: 400, idempotency_key: "m11-audit-same-key" }),
      }),
    )));
    const bodies = await Promise.all(results.map(async (response) => ({ status: response.status, text: await response.text() })));
    expect(bodies.every((row) => row.status === 200)).toBe(true);
    expect(bodies.every((row) => !leakText(row.text))).toBe(true);
    const parsed = bodies.map((row) => JSON.parse(row.text) as { gift_card: { current_balance_cents: number }; replayed: boolean });
    expect(parsed.filter((row) => row.replayed === false)).toHaveLength(1);
    expect(parsed.every((row) => row.gift_card.current_balance_cents === 600)).toBe(true);

    clearTenantContext();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const after = await sqlOne<{ current_balance_cents: number }>(
      `select current_balance_cents from gift_cards where store_id = $1 and code_last4 = $2`,
      [flagship!.id, code.replace(/-/g, "").slice(-4)],
    );
    expect(after?.current_balance_cents).toBe(600);
  });

  it("charges Stripe Connect fees from the Stripe provider row when Square is the default", async () => {
    await ensureDevOwner();
    const { PUT: saveProviders } = await import("../src/app/api/v1/staff/payments/providers/route");
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");

    const squareDefault = await saveProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram", {
      method: "PUT",
      headers: originHeaders(),
      body: JSON.stringify({ provider: "SQUARE", is_default: true, platform_fee_bps: 0, platform_fee_fixed_cts: 0 }),
    }));
    expect(squareDefault.status).toBe(200);
    const stripeFees = await saveProviders(new Request("http://127.0.0.1:43123/api/v1/staff/payments/providers?store=the-printed-page-ingram", {
      method: "PUT",
      headers: originHeaders(),
      body: JSON.stringify({ provider: "STRIPE_CONNECT", is_default: false, platform_fee_bps: 250, platform_fee_fixed_cts: 30 }),
    }));
    expect(stripeFees.status).toBe(200);

    const stripe = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-audit-stripe-fee",
        subtotal_cents: 2000,
        tax_cents: 165,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 2000 }],
        tenders: [{ provider: "STRIPE_CONNECT", amount_cents: 2165 }],
      }),
    }));
    expect(stripe.status).toBe(200);
    const body = await stripe.json() as { transactions: Array<{ platform_fee_cents: number }> };
    expect(body.transactions[0]?.platform_fee_cents).toBe(84);
  });

  it("claims Stripe Connect webhooks atomically and updates the payment under tenant RLS", async () => {
    const flagship = await ensureDevOwner();
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const { POST: connectWebhook } = await import("../src/app/api/v1/webhooks/stripe-connect/route");

    const stripe = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-audit-webhook-sale",
        subtotal_cents: 1500,
        tax_cents: 124,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 1500 }],
        tenders: [{ provider: "STRIPE_CONNECT", amount_cents: 1624 }],
      }),
    }));
    expect(stripe.status).toBe(200);
    const paymentId = (await stripe.json() as { transactions: Array<{ id: string; provider_payment_id: string }> }).transactions[0]!;
    await sql(
      `update payment_transactions set status = 'PENDING', settled_at = null where store_id = $1 and id = $2`,
      [flagship.id, paymentId.id],
    );

    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect_audit";
    const payload = JSON.stringify({
      id: "evt_connect_audit_parallel",
      type: "payment_intent.succeeded",
      data: { object: { id: paymentId.provider_payment_id } },
    });
    const signature = signStripePayload("whsec_connect_audit", payload);

    await asAppRole(async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => connectWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/stripe-connect", {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": signature },
        body: payload,
      }))));
      const bodies = await Promise.all(results.map(async (response) => {
        expect(response.status).toBe(200);
        return response.json() as Promise<{ already_processed: boolean }>;
      }));
      expect(bodies.filter((row) => row.already_processed === false)).toHaveLength(1);
      expect(bodies.filter((row) => row.already_processed === true)).toHaveLength(7);
    });

    clearTenantContext();
    await sql(`reset role`).catch(() => undefined);
    const updated = await sqlOne<{ status: string; settled_at: string | null }>(
      `select status, settled_at::text from payment_transactions where store_id = $1 and id = $2`,
      [flagship.id, paymentId.id],
    );
    expect(updated?.status).toBe("CAPTURED");
    expect(updated?.settled_at).toBeTruthy();
  });

  it("rejects invalid checkout UUIDs with a clean 400", async () => {
    await ensureDevOwner();
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const badItem = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-audit-bad-item",
        subtotal_cents: 500,
        tax_cents: 0,
        tenders: [{ provider: "CASH", amount_cents: 500 }],
        items: [{ catalog_item_id: "not-a-uuid", qty: 1 }],
      }),
    }));
    const badItemText = await badItem.text();
    expect(badItem.status).toBe(400);
    expect(leakText(badItemText)).toBe(false);
    expect(badItemText).toContain("catalog item id");

    const badCustomer = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        idempotency_key: "m11-audit-bad-customer",
        subtotal_cents: 500,
        tax_cents: 0,
        items: [{ title: "Counter sale", qty: 1, unit_price_cents: 500 }],
        tenders: [{ provider: "STORE_CREDIT", amount_cents: 500, customer_id: "also-not-a-uuid" }],
      }),
    }));
    const badCustomerText = await badCustomer.text();
    expect(badCustomer.status).toBe(400);
    expect(leakText(badCustomerText)).toBe(false);
    expect(badCustomerText).toContain("customer id");
  });
});
