// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { ingestBillingWebhook } from "../src/lib/billing-webhook";
import { hashPassword, issueCustomerSession, requireCustomer } from "../src/lib/customer-auth";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { ensureOwnerStaffAccount, hashPassword as hashStaffPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";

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
  const member = await sqlOne(`select id from store_memberships where user_sub = 'user:dev' and store_id = $1`, [store!.id]);
  if (!member) {
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ('user:dev', $1, 'OWNER', 'Dev Viewer')`,
      [store!.id],
    );
  } else {
    await sql(`update store_memberships set role = 'OWNER', access_status = 'ACTIVE' where user_sub = 'user:dev' and store_id = $1`, [store!.id]);
  }
  await sql(`update stores set closed_at = null, tax_rate_bps = 825 where id = $1`, [store!.id]);
  return store!;
}

afterEach(() => {
  clearTenantContext();
});

describe("CCRA-20 security and payment guards", () => {
  it("rejects a revoked customer session and a closed store", async () => {
    const store = await flagship();
    const account = await sqlOne<{ id: string }>(
      `insert into customer_accounts (store_id, email_normalized, password_hash, display_name)
       values ($1, 'ccra20-reader@example.com', $2, 'Reader')
       on conflict (store_id, email_normalized) do update set password_hash = excluded.password_hash, deleted_at = null
       returning id`,
      [store.id, await hashPassword("reader-password")],
    );
    const first = await issueCustomerSession(account!.id, store.id);
    const second = await issueCustomerSession(account!.id, store.id);
    const open = await requireCustomer(new Request("http://127.0.0.1:43123/api/v1/customer/me", {
      headers: { authorization: `Bearer ${first.access_token}` },
    }));
    expect(open).not.toBeInstanceOf(Response);

    const { POST: setPassword } = await import("../src/app/api/v1/customer/auth/password/route");
    const changed = await setPassword(new Request("http://127.0.0.1:43123/api/v1/customer/auth/password", {
      method: "POST",
      headers: headers({ authorization: `Bearer ${first.access_token}` }),
      body: JSON.stringify({
        mode: "set",
        store_slug: "the-printed-page-ingram",
        password: "reader-password-2",
      }),
    }));
    expect(changed.status).toBe(200);
    const kept = await requireCustomer(new Request("http://127.0.0.1:43123/api/v1/customer/me", {
      headers: { authorization: `Bearer ${first.access_token}` },
    }));
    expect(kept).not.toBeInstanceOf(Response);
    const revoked = await requireCustomer(new Request("http://127.0.0.1:43123/api/v1/customer/me", {
      headers: { authorization: `Bearer ${second.access_token}` },
    }));
    expect(revoked).toBeInstanceOf(Response);
    expect((revoked as Response).status).toBe(401);

    await sql(`update stores set closed_at = now() where id = $1`, [store.id]);
    await sql(`update customer_refresh_tokens set revoked_at = now() where store_id = $1 and account_id = $2`, [store.id, account!.id]);
    const closed = await requireCustomer(new Request("http://127.0.0.1:43123/api/v1/customer/me", {
      headers: { authorization: `Bearer ${first.access_token}` },
    }));
    expect(closed).toBeInstanceOf(Response);
    expect((closed as Response).status).toBe(401);
    await sql(`update stores set closed_at = null where id = $1`, [store.id]);
  });

  it("requires the current password on the first recovery save and rate-limits that check", async () => {
    await flagship();
    await ensureOwnerStaffAccount();
    const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now(), status = 'ACTIVE' where id = $1`, [
      account!.id,
      await hashStaffPassword("printed-page-owner"),
    ]);
    await sql(`delete from staff_recovery_questions where account_id = $1`, [account!.id]);
    await resetPersistedRateLimits();

    const { POST: signInRoute } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signInRoute(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
    }));
    expect(signed.status).toBe(200);
    const cookie = (signed.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("cypressbound_staff="))?.split(";")[0] ?? "";

    const { POST } = await import("../src/app/api/auth/recovery-questions/route");
    const missing = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie, "x-forwarded-for": "192.0.2.40" }),
      body: JSON.stringify({
        action: "save",
        questions: [
          { key: "birth_city", answer: "Ingram" },
          { key: "first_pet", answer: "Scout" },
        ],
      }),
    }));
    expect(missing.status).toBe(400);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const denied = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
        method: "POST",
        headers: headers({ cookie, "x-forwarded-for": "192.0.2.40" }),
        body: JSON.stringify({
          action: "save",
          current_password: "wrong-password",
          questions: [
            { key: "birth_city", answer: "Ingram" },
            { key: "first_pet", answer: "Scout" },
          ],
        }),
      }));
      expect(denied.status).toBe(400);
    }
    const limited = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie, "x-forwarded-for": "192.0.2.40" }),
      body: JSON.stringify({
        action: "save",
        current_password: "printed-page-owner",
        questions: [
          { key: "birth_city", answer: "Ingram" },
          { key: "first_pet", answer: "Scout" },
        ],
      }),
    }));
    expect(limited.status).toBe(429);

    const unknown = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.41" }),
      body: JSON.stringify({ email: "nobody-ccra20@example.com" }),
    }));
    const unconfigured = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.42" }),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL }),
    }));
    const unknownBody = await unknown.json() as { ok: boolean; configured: boolean; questions: unknown[] };
    const unconfiguredBody = await unconfigured.json() as { ok: boolean; configured: boolean; questions: unknown[] };
    expect(unknownBody).toMatchObject({ ok: true, configured: true });
    expect(unconfiguredBody).toMatchObject({ ok: true, configured: true });
    expect(unknownBody.questions).toHaveLength(2);
    expect(unconfiguredBody.questions).toHaveLength(2);
    expect(Object.keys(unknownBody).sort()).toEqual(Object.keys(unconfiguredBody).sort());
  });

  it("does not claim a customer sign-in email was sent when delivery is off", async () => {
    await flagship();
    const previous = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    const { POST } = await import("../src/app/api/v1/customer/auth/magic-link/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/v1/customer/auth/magic-link", {
      method: "POST",
      headers: headers({ "x-forwarded-for": "192.0.2.43" }),
      body: JSON.stringify({ email: "ccra20-magic@example.com", store_slug: "the-printed-page-ingram" }),
    }));
    if (previous) process.env.RESEND_API_KEY = previous;
    expect(response.status).toBe(200);
    const body = await response.json() as { emailDelivery?: boolean; message?: string };
    expect(body.emailDelivery).toBe(false);
    expect(body.message).toMatch(/store email is configured/);
  });

  it("ignores unpaid and stale Stripe checkout events", async () => {
    const store = await flagship();
    await sql(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit, billing_status)
       values ($1, 'TRIAL', 5, 'TRIALING')
       on conflict (store_id) do update set plan_tier = 'TRIAL', billing_status = 'TRIALING', last_stripe_event_created = null`,
      [store.id],
    );
    const unpaid = await ingestBillingWebhook(JSON.stringify({
      id: "evt_ccra20_unpaid",
      created: 1_800_000_100,
      type: "checkout.session.completed",
      data: { object: { customer: "cus_ccra", subscription: "sub_ccra", payment_status: "unpaid", metadata: { store_id: store.id } } },
    }), true);
    expect(unpaid.status).toBe("IGNORED");
    expect(await sqlOne(`select billing_status from store_subscriptions where store_id = $1`, [store.id])).toMatchObject({ billing_status: "TRIALING" });

    const paid = await ingestBillingWebhook(JSON.stringify({
      id: "evt_ccra20_paid",
      created: 1_800_000_200,
      type: "checkout.session.completed",
      data: { object: { customer: "cus_ccra", subscription: "sub_ccra", payment_status: "paid", metadata: { store_id: store.id } } },
    }), true);
    expect(paid.status).toBe("PROCESSED");
    expect(await sqlOne(`select billing_status from store_subscriptions where store_id = $1`, [store.id])).toMatchObject({ billing_status: "ACTIVE" });

    const stale = await ingestBillingWebhook(JSON.stringify({
      id: "evt_ccra20_stale",
      created: 1_800_000_150,
      type: "invoice.payment_failed",
      data: { object: { customer: "cus_ccra", metadata: { store_id: store.id } } },
    }), true);
    expect(stale.status).toBe("IGNORED");
    expect(await sqlOne(`select billing_status from store_subscriptions where store_id = $1`, [store.id])).toMatchObject({ billing_status: "ACTIVE" });
  });

  it("computes tax and catalog price on the server and blocks a clerk refund", async () => {
    const store = await flagship();
    const item = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, cost_cents, condition_grade)
       values ($1, 'book_new', $2, 'CCRA Tax Book', 2, 1000, 400, 'NEW')
       returning id`,
      [store.id, `CCRA-${Date.now()}`],
    );
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const underpaid = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `ccra20-under-${Date.now()}`,
        subtotal_cents: 1000,
        tax_cents: 0,
        items: [{ catalog_item_id: item!.id, qty: 1, unit_price_cents: 100 }],
        tenders: [{ provider: "CASH", amount_cents: 1000 }],
      }),
    }));
    expect(underpaid.status).toBe(400);

    const sold = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: `ccra20-sale-${Date.now()}`,
        subtotal_cents: 1000,
        tax_cents: 0,
        cash_tendered_cents: 2000,
        change_due_cents: 1,
        items: [{ catalog_item_id: item!.id, qty: 1, unit_price_cents: 100 }],
        tenders: [{ provider: "CASH", amount_cents: 1083 }],
      }),
    }));
    const soldBody = await sold.json() as { error?: string; transactions: Array<{ id: string }>; receipt?: { tax_cents: number; change_due_cents: number; lines: Array<{ unit_price_cents: number }> } };
    expect(sold.status, soldBody.error).toBe(200);
    expect(soldBody.receipt?.tax_cents).toBe(83);
    expect(soldBody.receipt?.change_due_cents).toBe(917);
    expect(soldBody.receipt?.lines[0]?.unit_price_cents).toBe(1000);

    const { POST: refund } = await import("../src/app/api/v1/staff/payments/[id]/refund/route");
    const first = await refund(
      new Request(`http://127.0.0.1:43123/api/v1/staff/payments/${soldBody.transactions[0]!.id}/refund?store=the-printed-page-ingram`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ amount_cents: 1083, idempotency_key: "ccra20-refund" }),
      }),
      { params: Promise.resolve({ id: soldBody.transactions[0]!.id }) },
    );
    expect(first.status).toBe(200);
    const replay = await refund(
      new Request(`http://127.0.0.1:43123/api/v1/staff/payments/${soldBody.transactions[0]!.id}/refund?store=the-printed-page-ingram`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ amount_cents: 1083, idempotency_key: "ccra20-refund" }),
      }),
      { params: Promise.resolve({ id: soldBody.transactions[0]!.id }) },
    );
    expect(replay.status).toBe(200);
    const refunded = await sqlOne<{ refunded_cents: number }>(
      `select refunded_cents from payment_transactions where id = $1`,
      [soldBody.transactions[0]!.id],
    );
    expect(refunded?.refunded_cents).toBe(1083);

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
    const clerkRefund = await refund(
      new Request(`http://127.0.0.1:43123/api/v1/staff/payments/${soldBody.transactions[0]!.id}/refund?store=the-printed-page-ingram`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ amount_cents: 100, idempotency_key: "ccra20-clerk-refund" }),
      }),
      { params: Promise.resolve({ id: soldBody.transactions[0]!.id }) },
    );
    expect(clerkRefund.status).toBe(403);
    const { PATCH } = await import("../src/app/api/catalog/[id]/route");
    const clerkPrice = await PATCH(new Request(`http://127.0.0.1:43123/api/catalog/${item!.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ retail_price_cents: 1200, cost_cents: 500 }),
    }), { params: Promise.resolve({ id: item!.id }) });
    expect(clerkPrice.status).toBe(403);
    await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [store.id]);
  });

  it("lets a pending clerk accept an invite and blocks that clerk from changing staff roles", async () => {
    const store = await flagship();
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status, password_hash, password_set_at)
       values ('ccra20-clerk@example.com', 'staff:ccra20-clerk', 'CCRA Clerk', 'ACTIVE', $1, now())
       on conflict (user_sub) do update set password_hash = excluded.password_hash, status = 'ACTIVE'`,
      [await hashStaffPassword("ccra20-clerk-password")],
    );
    await sql(`delete from store_memberships where user_sub = 'staff:ccra20-clerk' and store_id = $1`, [store.id]);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name, access_status)
       values ('staff:ccra20-clerk', $1, 'CLERK', 'CCRA Clerk', 'PENDING')`,
      [store.id],
    );
    const accepted = await runWithTenant(
      { userSub: "staff:ccra20-clerk", storeId: store.id, role: "CLERK" },
      () => sqlOne<{ result: string }>(
        `select app_private.staff_accept_pending_invite($1, $2::uuid) as result`,
        ["staff:ccra20-clerk", store.id],
      ),
    );
    expect(accepted?.result).toBe("ok");
    expect(await sqlOne(`select access_status from store_memberships where user_sub = 'staff:ccra20-clerk' and store_id = $1`, [store.id]))
      .toMatchObject({ access_status: "ACTIVE" });
    await expect(runWithTenant(
      { userSub: "staff:ccra20-clerk", storeId: store.id, role: "CLERK" },
      () => sql(`update store_memberships set role = 'OWNER' where user_sub = 'staff:ccra20-clerk' and store_id = $1`, [store.id]),
    )).rejects.toThrow(/owner or manager/i);
    await sql(`delete from store_memberships where user_sub = 'staff:ccra20-clerk' and store_id = $1`, [store.id]);
  });

  it("returns only public catalog fields from the storefront search", async () => {
    const store = await flagship();
    await sql(
      `insert into catalog_items (store_id, item_type, sku, title, author, isbn_13, qty_on_hand, retail_price_cents, cost_cents, condition_grade)
       values ($1, 'book_new', $2, 'Cypress Search Lantern', 'Shelf Author', '9780000000019', 1, 1400, 300, 'NEW')`,
      [store.id, `CCRA-SEARCH-${Date.now()}`],
    );
    const { GET } = await import("../src/app/api/public/[storeSlug]/catalog/route");
    const response = await GET(
      new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/catalog?q=Cypress%20Search%20Lantern", {
        headers: { "x-forwarded-for": "192.0.2.44" },
      }),
      { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { results: Array<Record<string, unknown>> };
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.results.length).toBeLessThanOrEqual(10);
    expect(body.results[0]).toMatchObject({
      title: "Cypress Search Lantern",
      author: "Shelf Author",
      isbn: "9780000000019",
      condition: "NEW",
      retail_price_cents: 1400,
      in_stock: true,
    });
    expect(JSON.stringify(body)).not.toMatch(/cost_cents|sku|margin|email/i);
  });
});
