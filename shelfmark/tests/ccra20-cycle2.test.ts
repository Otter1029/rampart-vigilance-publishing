// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ingestBillingWebhook } from "../src/lib/billing-webhook";
import { createMagicLink, hashPassword, issueCustomerSession, requireCustomer } from "../src/lib/customer-auth";
import { sql, sqlOne } from "../src/lib/db";
import { clientIp, resetPersistedRateLimits } from "../src/lib/rate-limit";
import { ensureStoreReady } from "../src/lib/seed";
import { ensureFlagshipAaronOwner, ensureOwnerStaffAccount, hashPassword as hashStaffPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { clearTenantContext } from "../src/lib/tenant-context";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function flagship() {
  await ensureStoreReady();
  clearTenantContext();
  await sql(`reset role`).catch(() => undefined);
  const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  expect(store).toBeTruthy();
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name)
     values ('user:dev', $1, 'OWNER', 'Dev Viewer')
     on conflict (user_sub, store_id) do update set role = 'OWNER', access_status = 'ACTIVE'`,
    [store!.id],
  );
  await sql(`update stores set closed_at = null, tax_rate_bps = 825 where id = $1`, [store!.id]);
  await ensureOwnerStaffAccount();
  await ensureFlagshipAaronOwner();
  return store!;
}

afterEach(() => {
  clearTenantContext();
});

describe("CCRA-20 cycle 2 closeout", () => {
  it("returns the same recovery lookup shape for enrolled and unknown emails", async () => {
    await flagship();
    await resetPersistedRateLimits();
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    expect(account).toBeTruthy();
    await sql(`select app_private.staff_replace_recovery_questions($1::uuid, $2::text[], $3::text[])`, [
      account!.id,
      ["birth_city", "first_pet"],
      [await hashStaffPassword("ingram"), await hashStaffPassword("scout")],
    ]);
    const { POST } = await import("../src/app/api/auth/recovery-questions/route");
    const enrolled = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.61" }),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL }),
    }));
    const unknown = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.62" }),
      body: JSON.stringify({ email: "cycle2-unknown@example.com" }),
    }));
    const enrolledBody = await enrolled.json() as { ok: boolean; configured: boolean; questions: Array<{ key: string; label: string }> };
    const unknownBody = await unknown.json() as { ok: boolean; configured: boolean; questions: Array<{ key: string; label: string }> };
    expect(enrolledBody.configured).toBe(true);
    expect(enrolledBody.questions).toHaveLength(2);
    expect(unknownBody.configured).toBe(true);
    expect(unknownBody.questions).toHaveLength(2);
    expect(Object.keys(enrolledBody).sort()).toEqual(["configured", "ok", "questions"]);
    expect(Object.keys(unknownBody).sort()).toEqual(["configured", "ok", "questions"]);
    const again = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.63" }),
      body: JSON.stringify({ email: "cycle2-unknown@example.com" }),
    }));
    expect(await again.json()).toEqual(unknownBody);

    const { POST: reset } = await import("../src/app/api/auth/recovery-reset/route");
    const failed = await reset(new Request("http://127.0.0.1:43123/api/auth/recovery-reset", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.64" }),
      body: JSON.stringify({ email: "cycle2-unknown@example.com", answers: ["austin", "scout"], password: "new-owner-password" }),
    }));
    expect(failed.status).toBe(400);
    expect(await failed.json()).toMatchObject({ error: "Those answers did not match." });
  });

  it("runs a tenantless production query as cypressbound_app", async () => {
    await flagship();
    vi.stubEnv("NODE_ENV", "production");
    try {
      clearTenantContext();
      const row = await sqlOne<{ current_user: string }>(`select current_user`);
      expect(row?.current_user).toBe("cypressbound_app");
    } finally {
      vi.unstubAllEnvs();
      clearTenantContext();
    }
  });

  it("does not let a rotating x-real-ip bypass the public profile rate limit", async () => {
    await flagship();
    await resetPersistedRateLimits();
    expect(clientIp(new Request("http://127.0.0.1/api/public/the-printed-page-ingram/profile", {
      headers: { "x-real-ip": "192.0.2.70" },
    }))).toBe("unknown");
    const { GET } = await import("../src/app/api/public/[storeSlug]/profile/route");
    let limited = 0;
    for (let index = 0; index < 45; index += 1) {
      const response = await GET(
        new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/profile", {
          headers: { "x-real-ip": `192.0.2.${index + 1}` },
        }),
        { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) },
      );
      if (response.status === 429) limited += 1;
      else expect(response.status).toBe(200);
    }
    expect(limited).toBeGreaterThan(0);
  });

  it("does not let a rotating cf-connecting-ip bypass the public profile rate limit", async () => {
    await flagship();
    await resetPersistedRateLimits();
    vi.stubEnv("TRUST_CLOUDFLARE_EDGE", "");
    try {
      expect(clientIp(new Request("http://127.0.0.1/api/public/the-printed-page-ingram/profile", {
        headers: { "cf-connecting-ip": "192.0.2.90" },
      }))).toBe("unknown");
      const { GET } = await import("../src/app/api/public/[storeSlug]/profile/route");
      let limited = 0;
      for (let index = 0; index < 45; index += 1) {
        const response = await GET(
          new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/profile", {
            headers: { "cf-connecting-ip": `198.51.100.${index + 1}` },
          }),
          { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) },
        );
        if (response.status === 429) limited += 1;
        else expect(response.status).toBe(200);
      }
      expect(limited).toBeGreaterThan(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("blocks a clerk sales refund and requires an idempotency key", async () => {
    const store = await flagship();
    const item = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1, 'book_new', $2, 'Cycle Two Refund Book', 2, 1000, 'NEW')
       returning id`,
      [store.id, `CYCLE2-REFUND-${Date.now()}`],
    );
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const sold = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-sale-${Date.now()}`,
        subtotal_cents: 1000,
        items: [{ catalog_item_id: item!.id, qty: 1 }],
        tenders: [{ provider: "CASH", amount_cents: 1083 }],
      }),
    }));
    const soldBody = await sold.json() as { order_ref?: string; error?: string };
    expect(sold.status, soldBody.error).toBe(200);
    const { POST: refund } = await import("../src/app/api/v1/staff/sales/refund/route");
    const missingKey = await refund(new Request("http://127.0.0.1:43123/api/v1/staff/sales/refund?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ order_ref: soldBody.order_ref, restock: true }),
    }));
    expect(missingKey.status).toBe(400);

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
    const clerkRefund = await refund(new Request("http://127.0.0.1:43123/api/v1/staff/sales/refund?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ order_ref: soldBody.order_ref, restock: true, idempotency_key: "cycle2-clerk-refund" }),
    }));
    expect(clerkRefund.status).toBe(403);
    await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
  });

  it("rejects empty checkout items, clerk custom lines, and untaxed catalog books", async () => {
    const store = await flagship();
    const item = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1, 'book_new', $2, 'Cycle Two Tax Book', 3, 1000, 'NEW')
       returning id`,
      [store.id, `CYCLE2-TAX-${Date.now()}`],
    );
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const empty = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-empty-${Date.now()}`,
        subtotal_cents: 2500,
        items: [],
        tenders: [{ provider: "CASH", amount_cents: 2706 }],
      }),
    }));
    expect(empty.status).toBe(400);

    const taxed = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-gift-flag-${Date.now()}`,
        subtotal_cents: 1000,
        gift_card_sale: true,
        items: [{ catalog_item_id: item!.id, qty: 1 }],
        tenders: [{ provider: "CASH", amount_cents: 1083 }],
      }),
    }));
    const taxedBody = await taxed.json() as { error?: string; receipt?: { tax_cents: number } };
    expect(taxed.status, taxedBody.error).toBe(200);
    expect(taxedBody.receipt?.tax_cents).toBe(83);

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
    const clerkCustom = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-clerk-custom-${Date.now()}`,
        subtotal_cents: 500,
        items: [{ title: "Custom line", qty: 1, unit_price_cents: 500 }],
        tenders: [{ provider: "CASH", amount_cents: 541 }],
      }),
    }));
    expect(clerkCustom.status).toBe(403);
    await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
  });

  it("taxes a clerk coffee sale and rejects an unpriced clerk catalog sale", async () => {
    const store = await flagship();
    const coffee = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents)
       values ($1, 'coffee_beverage', $2, 'Cycle Two Coffee', 4, 1000)
       returning id`,
      [store.id, `CYCLE2-COFFEE-${Date.now()}`],
    );
    const unpriced = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1, 'book_new', $2, 'Cycle Two Unpriced Book', 2, null, 'NEW')
       returning id`,
      [store.id, `CYCLE2-UNPRICED-${Date.now()}`],
    );
    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const untaxedCoffee = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-clerk-coffee-untaxed-${Date.now()}`,
        subtotal_cents: 1000,
        items: [{ catalog_item_id: coffee!.id, qty: 1, gift_card: true }],
        tenders: [{ provider: "CASH", amount_cents: 1000 }],
      }),
    }));
    expect(untaxedCoffee.status).not.toBe(200);
    const coffeeSale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-clerk-coffee-${Date.now()}`,
        subtotal_cents: 1000,
        items: [{ catalog_item_id: coffee!.id, qty: 1, gift_card: true }],
        tenders: [{ provider: "CASH", amount_cents: 1083 }],
      }),
    }));
    const coffeeBody = await coffeeSale.json() as { error?: string; receipt?: { tax_cents: number } };
    expect(coffeeSale.status, coffeeBody.error).toBe(200);
    expect(coffeeBody.receipt?.tax_cents).toBe(83);

    const unpricedSale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `cycle2-clerk-unpriced-${Date.now()}`,
        subtotal_cents: 1,
        items: [{ catalog_item_id: unpriced!.id, qty: 1, unit_price_cents: 1 }],
        tenders: [{ provider: "CASH", amount_cents: 1 }],
      }),
    }));
    expect([400, 403]).toContain(unpricedSale.status);
    expect(unpricedSale.status).not.toBe(200);
    await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
  });

  it("returns no catalog rows when the cleaned search is empty", async () => {
    await flagship();
    const { GET } = await import("../src/app/api/public/[storeSlug]/catalog/route");
    const response = await GET(
      new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/catalog?q=%25_", {
        headers: { "x-forwarded-for": "192.0.2.80" },
      }),
      { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ query: "%_", results: [] });
  });

  it("pauses an unknown Stripe subscription status", async () => {
    const store = await flagship();
    await sql(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit, billing_status)
       values ($1, 'STANDARD', 5, 'ACTIVE')
       on conflict (store_id) do update set billing_status = 'ACTIVE', last_stripe_event_created = null`,
      [store.id],
    );
    const result = await ingestBillingWebhook(JSON.stringify({
      id: `evt_cycle2_unknown_${Date.now()}`,
      created: 1_900_000_100,
      type: "customer.subscription.updated",
      data: { object: { id: "sub_cycle2", customer: "cus_cycle2", status: "", metadata: { store_id: store.id } } },
    }), true);
    expect(result.status).toBe("PROCESSED");
    expect(await sqlOne(`select billing_status from store_subscriptions where store_id = $1`, [store.id])).toMatchObject({ billing_status: "PAUSED" });
  });

  it("rejects a magic link for a closed store and revokes a customer logout", async () => {
    const store = await flagship();
    const account = await sqlOne<{ id: string }>(
      `insert into customer_accounts (store_id, email_normalized, password_hash, display_name)
       values ($1, 'cycle2-reader@example.com', $2, 'Reader')
       on conflict (store_id, email_normalized) do update set password_hash = excluded.password_hash, deleted_at = null
       returning id`,
      [store.id, await hashPassword("reader-password")],
    );
    const token = await createMagicLink(store.id, account!.id);
    await sql(`update stores set closed_at = now() where id = $1`, [store.id]);
    const { POST: consume } = await import("../src/app/api/v1/customer/auth/magic-link/consume/route");
    const closed = await consume(new Request("http://127.0.0.1:43123/api/v1/customer/auth/magic-link/consume", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ token }),
    }));
    expect(closed.status).toBe(401);
    await sql(`update stores set closed_at = null where id = $1`, [store.id]);

    const session = await issueCustomerSession(account!.id, store.id);
    const { POST: logout } = await import("../src/app/api/v1/customer/auth/logout/route");
    const signedOut = await logout(new Request("http://127.0.0.1:43123/api/v1/customer/auth/logout", {
      method: "POST",
      headers: headers({ authorization: `Bearer ${session.access_token}` }),
    }));
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.getSetCookie?.().some((value) => value.startsWith("__Host-cb_customer=") && value.includes("Max-Age=0"))).toBe(true);
    const denied = await requireCustomer(new Request("http://127.0.0.1:43123/api/v1/customer/me", {
      headers: { authorization: `Bearer ${session.access_token}` },
    }));
    expect(denied).toBeInstanceOf(Response);
    expect((denied as Response).status).toBe(401);
  });
});
