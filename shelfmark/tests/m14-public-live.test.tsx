// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { signAccessToken } from "../src/lib/api-auth";
import { sql, sqlOne } from "../src/lib/db";
import { clientIp } from "../src/lib/rate-limit";
import { ensureStoreReady } from "../src/lib/seed";
import { clearTenantContext } from "../src/lib/tenant-context";
import PrivacyPage from "../src/app/privacy/page";
import RefundsPage from "../src/app/refunds/page";
import TermsPage from "../src/app/terms/page";

const ROOT = path.resolve(__dirname, "..");

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

describe("public launch pages and health", () => {
  it("renders terms and privacy for Rampart Vigilance Publishing LLC", () => {
    const terms = renderToStaticMarkup(<TermsPage />);
    const privacy = renderToStaticMarkup(<PrivacyPage />);
    const refunds = renderToStaticMarkup(<RefundsPage />);
    for (const html of [terms, privacy, refunds]) {
      expect(html).toContain("Rampart Vigilance Publishing LLC");
      expect(html).toContain("Texas");
      expect(html).toContain("CypressBound");
      expect(html).toContain("info@cypressbound.com");
      expect(html).toContain("December 27, 2026");
      expect(html).toContain("TX SOS File #805847716");
      expect(html).toContain("610 Highway 39, Unit B, Ingram, TX 78025");
      expect(html).toContain("Registered Agents Inc., 5900 Balcones Dr Ste 100, Austin, TX 78731");
      expect(html).toContain("(210) 452-5413");
      expect(html).toContain('href="/terms"');
      expect(html).toContain('href="/privacy"');
      expect(html).toContain('href="/refunds"');
      expect(html).not.toContain("The Printed Page");
    }
    expect(terms).toContain("Terms of Service");
    expect(terms).toContain("14-day free trial");
    expect(terms).toContain("$49/month");
    expect(terms).toContain("$499/year");
    expect(terms).toContain("1.5 Subscriptions, billing, and automatic renewal");
    expect(terms).toContain("1.6 Taxes");
    expect(terms).toContain("1.8 Customer data ownership");
    expect(terms).toContain("1.10 Suspension, termination, and account deletion");
    expect(terms).toContain("1.14 Governing law and venue");
    expect(terms).toContain("https://cypressbound.com/terms.html");
    expect(privacy).toContain("Privacy Policy");
    expect(privacy).toContain("Only the store owner and managers can open employee records");
    expect(privacy).toContain("profile photo");
    expect(privacy).toContain("Stripe and Square");
    expect(privacy).toContain("2.6 Privacy rights");
    expect(privacy).toContain("TDPSA");
    expect(privacy).toContain("CCPA");
    expect(privacy).toContain("2.7 Security, retention, and account deletion");
    expect(refunds).toContain("3.1 Free trial");
    expect(refunds).toContain("3.2 Cancel anytime");
    expect(refunds).toContain("3.3 Refunds");
    expect(refunds).toContain("3.4 Billing errors");
    expect(refunds).toContain("https://cypressbound.com/refunds.html");
  });

  it("links the legal pages from the front door, sign-in, and sign-up", async () => {
    const door = await readFile(path.join(ROOT, "src/components/PublicFrontDoor.tsx"), "utf8");
    const gate = await readFile(path.join(ROOT, "src/components/SignInGate.tsx"), "utf8");
    const signup = await readFile(path.join(ROOT, "src/components/SignupGate.tsx"), "utf8");
    for (const source of [door, gate, signup]) {
      expect(source).toContain("LegalLinks");
    }
    expect(signup).toContain('href="/terms"');
    expect(signup).toContain('href="/privacy"');
  });

  it("returns liveness and a database readiness ping without secrets", async () => {
    const { GET: health } = await import("../src/app/api/health/route");
    const live = await health();
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ ok: true });

    await ensureStoreReady();
    const { GET: ready } = await import("../src/app/api/ready/route");
    const ping = await ready();
    expect(ping.status).toBe(200);
    const body = await ping.json() as Record<string, unknown>;
    expect(body).toEqual({ ok: true, db: "ok" });
    expect(JSON.stringify(body)).not.toMatch(/password|secret|stack|postgres/i);
  });

  it("prefers the proxy IP and the rightmost forwarded hop", () => {
    const spoofed = new Request("http://127.0.0.1/api/health", {
      headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.4", "x-real-ip": "192.0.2.8" },
    });
    expect(clientIp(spoofed)).toBe("198.51.100.4");
    const forwarded = new Request("http://127.0.0.1/api/health", {
      headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.4" },
    });
    expect(clientIp(forwarded)).toBe("198.51.100.4");
  });
});

describe("account deletion and store closure", () => {
  it("deletes a clerk login, sessions, and unused links right away", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const store = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('live-clerk-delete', 'Clerk Delete Books', 'Clerk Delete Books', '2 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    const ownerSub = "user:live-owner";
    const clerkSub = "user:live-clerk";
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ($1,$2,'OWNER','Owner'), ($3,$2,'CLERK','Clerk')
       on conflict (user_sub, store_id) do update set role = excluded.role`,
      [ownerSub, store!.id, clerkSub],
    );
    const account = await sqlOne<{ id: string }>(
      `insert into staff_accounts (email, user_sub, display_name, password_hash, status)
       values ('clerk-live@example.com', $1, 'Clerk', 'scrypt$test', 'ACTIVE')
       on conflict (user_sub) do update set email = excluded.email, status = 'ACTIVE', display_name = 'Clerk'
       returning id`,
      [clerkSub],
    );
    await sql(
      `insert into staff_sessions (account_id, token_hash, expires_at, store_id)
       values ($1, $2, now() + interval '1 day', $3)`,
      [account!.id, `session-${randomUUID()}`, store!.id],
    );
    await sql(
      `insert into staff_auth_tokens (account_id, purpose, token_hash, expires_at, store_id)
       values ($1, 'RESET', $2, now() + interval '1 hour', $3)`,
      [account!.id, `token-${randomUUID()}`, store!.id],
    );

    const token = await signAccessToken(clerkSub, "sid-live-clerk");
    const { POST } = await import("../src/app/api/v1/account/deletion/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/v1/account/deletion", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": store!.id,
        "idempotency-key": randomUUID(),
      }),
      body: JSON.stringify({ confirm: true }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { status: "COMPLETED" } });

    const deleted = await sqlOne<{ status: string; email: string; display_name: string }>(
      `select status, email, display_name from staff_accounts where id = $1`,
      [account!.id],
    );
    expect(deleted?.status).toBe("DISABLED");
    expect(deleted?.display_name).toBe("Deleted account");
    expect(deleted?.email).toMatch(/^deleted\+/);
    const sessions = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_sessions where account_id = $1 and revoked_at is null`,
      [account!.id],
    );
    const tokens = await sqlOne<{ n: string }>(
      `select count(*)::text as n from staff_auth_tokens where account_id = $1 and revoked_at is null and used_at is null`,
      [account!.id],
    );
    expect(sessions?.n).toBe("0");
    expect(tokens?.n).toBe("0");
    const membership = await sqlOne(`select id from store_memberships where user_sub = $1`, [clerkSub]);
    expect(membership).toBeNull();

    await sql(`delete from staff_auth_tokens where account_id = $1`, [account!.id]);
    await sql(`delete from staff_sessions where account_id = $1`, [account!.id]);
    await sql(`delete from staff_accounts where id = $1`, [account!.id]);
    await sql(`delete from account_deletion_requests where store_id = $1`, [store!.id]);
    await sql(`delete from stores where id = $1`, [store!.id]);
  });

  it("lets a sole owner delete the login after the store is closed", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const store = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('live-sole-close', 'Sole Close Books', 'Sole Close Books', '3 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name, closed_at = null
       returning id`,
    );
    const ownerSub = "user:live-sole";
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ($1,$2,'OWNER','Sole Owner')
       on conflict (user_sub, store_id) do update set role = 'OWNER'`,
      [ownerSub, store!.id],
    );
    const token = await signAccessToken(ownerSub, "sid-live-sole");
    const { POST: closeStore } = await import("../src/app/api/v1/account/store-closure/route");
    const closed = await closeStore(new Request("http://127.0.0.1:43123/api/v1/account/store-closure", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": store!.id,
      }),
      body: JSON.stringify({ confirm: true }),
    }));
    expect(closed.status).toBe(200);
    const row = await sqlOne<{ closed_at: string | null }>(`select closed_at::text from stores where id = $1`, [store!.id]);
    expect(row?.closed_at).toBeTruthy();

    const { POST: deleteAccount } = await import("../src/app/api/v1/account/deletion/route");
    const deleted = await deleteAccount(new Request("http://127.0.0.1:43123/api/v1/account/deletion", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": store!.id,
        "idempotency-key": randomUUID(),
      }),
      body: JSON.stringify({ confirm: true }),
    }));
    expect(deleted.status).toBe(200);

    await sql(`delete from store_closure_requests where store_id = $1`, [store!.id]);
    await sql(`delete from account_deletion_requests where store_id = $1`, [store!.id]);
    await sql(`delete from stores where id = $1`, [store!.id]);
  });

  it("requires a store slug for a customer magic link and keeps mail defaults off Tenant #1", async () => {
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/v1/customer/auth/magic-link/route");
    const missing = await POST(new Request("http://127.0.0.1:43123/api/v1/customer/auth/magic-link", {
      method: "POST",
      headers: originHeaders({ "x-forwarded-for": "192.0.2.55" }),
      body: JSON.stringify({ email: "reader@example.com" }),
    }));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: "Choose the store for this sign-in link." });

    const mail = await readFile(path.join(ROOT, "src/lib/staff-mail.ts"), "utf8");
    const layout = await readFile(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    const account = await readFile(path.join(ROOT, "src/components/CustomerAccount.tsx"), "utf8");
    const hardware = await readFile(path.join(ROOT, "src/components/m12/MobileHardwareSettingsCard.tsx"), "utf8");
    const payments = await readFile(path.join(ROOT, "src/components/m11/PaymentsSettingsCard.tsx"), "utf8");
    const square = await readFile(path.join(ROOT, "src/lib/square.ts"), "utf8");
    const exportsLib = await readFile(path.join(ROOT, "src/lib/exports.ts"), "utf8");
    expect(layout).toContain("brandTitle()");
    expect(layout).not.toContain("The Printed Page");
    expect(mail).toContain('process.env.STAFF_MAIL_FROM?.trim() || "CypressBound <noreply@cypressbound.com>"');
    expect(mail).not.toContain("beth.t@example.com");
    expect(mail).not.toContain("The Printed Page");
    for (const source of [account, hardware, payments, square, exportsLib]) {
      expect(source).not.toContain("The Printed Page");
      expect(source).not.toContain("Ingram, TX");
      expect(source).not.toContain("610 Highway 39");
    }
  });

  it("rate-limits password reset attempts by proxy IP", async () => {
    await ensureStoreReady();
    const { POST } = await import("../src/app/api/auth/reset-password/route");
    let limited = false;
    for (let i = 0; i < 14; i += 1) {
      const response = await POST(new Request("http://127.0.0.1:43123/api/auth/reset-password", {
        method: "POST",
        headers: originHeaders({ "x-forwarded-for": "192.0.2.44" }),
        body: JSON.stringify({ token: "short", password: "long-enough-password" }),
      }));
      if (response.status === 429) limited = true;
    }
    expect(limited).toBe(true);
  });
});

describe("founder billing and Clover handshake", () => {
  it("returns setup-needed checkout when Stripe is unset and records the founder lifecycle", async () => {
    await ensureStoreReady();
    clearTenantContext();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDER_MONTHLY;
    delete process.env.STRIPE_PRICE_FOUNDER_YEARLY;

    const store = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('live-billing', 'Billing Books', 'Billing Books', '4 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ('user:live-billing', $1, 'OWNER', 'Billing Owner')
       on conflict (user_sub, store_id) do update set role = 'OWNER'`,
      [store!.id],
    );
    await sql(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit, billing_status, trial_ends_at)
       values ($1, 'TRIAL', 3, 'TRIALING', now() + interval '14 days')
       on conflict (store_id) do update set plan_tier = 'TRIAL', billing_status = 'TRIALING', trial_ends_at = now() + interval '14 days'`,
      [store!.id],
    );
    const token = await signAccessToken("user:live-billing", "sid-live-billing");
    const { POST: checkout } = await import("../src/app/api/v1/staff/billing/checkout/route");
    const missing = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/billing/checkout", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": store!.id,
      }),
      body: JSON.stringify({ interval: "month" }),
    }));
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({
      error: "STRIPE_CHECKOUT_NOT_CONFIGURED",
      configured: false,
    });

    const { ingestBillingWebhook } = await import("../src/lib/billing-webhook");
    const completed = await ingestBillingWebhook(JSON.stringify({
      id: "evt_live_checkout",
      type: "checkout.session.completed",
      data: { object: { customer: "cus_live", subscription: "sub_live", payment_status: "paid", metadata: { store_id: store!.id } } },
    }), true);
    expect(completed.status).toBe("PROCESSED");
    expect(await sqlOne<{ plan_tier: string; billing_status: string; stripe_customer_id: string; stripe_subscription_id: string }>(
      `select plan_tier, billing_status, stripe_customer_id, stripe_subscription_id from store_subscriptions where store_id = $1`,
      [store!.id],
    )).toMatchObject({
      plan_tier: "FOUNDER",
      billing_status: "ACTIVE",
      stripe_customer_id: "cus_live",
      stripe_subscription_id: "sub_live",
    });

    await sql(`update store_subscriptions set plan_tier = 'PRO', billing_status = 'ACTIVE' where store_id = $1`, [store!.id]);
    const failed = await ingestBillingWebhook(JSON.stringify({
      id: "evt_live_failed",
      type: "invoice.payment_failed",
      data: { object: { customer: "cus_live", subscription: "sub_live", metadata: { store_id: store!.id } } },
    }), true);
    expect(failed.status).toBe("PROCESSED");
    expect(await sqlOne<{ billing_status: string; plan_tier: string }>(
      `select billing_status, plan_tier from store_subscriptions where store_id = $1`,
      [store!.id],
    )).toMatchObject({ billing_status: "PAST_DUE", plan_tier: "PRO" });

    const canceled = await ingestBillingWebhook(JSON.stringify({
      id: "evt_live_cancel",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_live", customer: "cus_live", status: "canceled", metadata: { store_id: store!.id } } },
    }), true);
    expect(canceled.status).toBe("PROCESSED");
    expect(await sqlOne<{ plan_tier: string }>(
      `select plan_tier from store_subscriptions where store_id = $1`,
      [store!.id],
    )).toMatchObject({ plan_tier: "PAUSED" });

    await sql(`delete from billing_webhook_events where store_id = $1`, [store!.id]);
    await sql(`delete from store_subscriptions where store_id = $1`, [store!.id]);
    await sql(`delete from store_memberships where store_id = $1`, [store!.id]);
    await sql(`delete from stores where id = $1`, [store!.id]);
  });

  it("defaults a store with no subscription to trial and pauses an expired trial", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const { loadEntitlements } = await import("../src/lib/entitlements");
    const bare = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('live-bare-plan', 'Bare Plan Books', 'Bare Plan Books', '5 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    expect((await loadEntitlements(bare!.id)).planTier).toBe("TRIAL");

    const expired = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('live-expired-trial', 'Expired Trial Books', 'Expired Trial Books', '6 Main Street')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into store_subscriptions (store_id, plan_tier, seat_limit, billing_status, trial_ends_at)
       values ($1, 'TRIAL', 3, 'TRIALING', now() - interval '1 day')
       on conflict (store_id) do update set plan_tier = 'TRIAL', trial_ends_at = now() - interval '1 day'`,
      [expired!.id],
    );
    expect((await loadEntitlements(expired!.id)).planTier).toBe("PAUSED");

    const previousPilot = process.env.CYPRESSBOUND_SINGLE_STORE_PILOT;
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = "on";
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    expect((await loadEntitlements(flagship!.id)).planTier).toBe("PRO");
    process.env.CYPRESSBOUND_SINGLE_STORE_PILOT = previousPilot;

    await sql(`delete from store_subscriptions where store_id = $1`, [expired!.id]);
    await sql(`delete from stores where id in ($1, $2)`, [bare!.id, expired!.id]);
  });

  it("answers the Clover verification handshake before signature checks", async () => {
    const { POST } = await import("../src/app/api/v1/webhooks/clover/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verificationCode: "clover-check-123" }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verificationCode: "clover-check-123" });
  });
});
