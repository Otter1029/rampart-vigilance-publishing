// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { signAccessToken } from "../src/lib/api-auth";
import { ingestBillingWebhook } from "../src/lib/billing-webhook";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";
import { FOUNDER_ANNUAL_CENTS, FOUNDER_MONTHLY_CENTS, founderCheckoutFields } from "../src/lib/stripe-billing";
import { clearTenantContext } from "../src/lib/tenant-context";

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function billingStore(slug: string, userSub: string) {
  const store = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ($1, 'Founder Books', 'Founder Books', '8 Main Street')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
    [slug],
  );
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name)
     values ($2, $1, 'OWNER', 'Founder Owner')
     on conflict (user_sub, store_id) do update set role = 'OWNER'`,
    [store!.id, userSub],
  );
  await sql(
    `insert into store_subscriptions (store_id, plan_tier, seat_limit, billing_status, trial_ends_at)
     values ($1, 'TRIAL', 3, 'TRIALING', now() + interval '14 days')
     on conflict (store_id) do update
       set plan_tier = 'TRIAL', billing_status = 'TRIALING', billing_interval = null, trial_ends_at = now() + interval '14 days'`,
    [store!.id],
  );
  return store!.id;
}

describe("founder checkout and webhook mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDER_MONTHLY;
    delete process.env.STRIPE_PRICE_FOUNDER_ANNUAL;
    delete process.env.STRIPE_PRICE_FOUNDER_YEARLY;
    delete process.env.STRIPE_REQUIRE_TOS_CONSENT;
    clearTenantContext();
  });

  it("builds monthly and annual founder checkout payloads", () => {
    const monthly = founderCheckoutFields({
      storeId: "11111111-1111-4111-8111-111111111111",
      interval: "month",
      priceId: "price_monthly",
      origin: "https://cypressbound.apps.grok.bot",
    });
    const annual = founderCheckoutFields({
      storeId: "11111111-1111-4111-8111-111111111111",
      interval: "year",
      priceId: "price_annual",
      origin: "https://cypressbound.apps.grok.bot",
    });
    expect(monthly.mode).toBe("subscription");
    expect(monthly["line_items[0][price]"]).toBe("price_monthly");
    expect(monthly["line_items[0][quantity]"]).toBe("1");
    expect(monthly["subscription_data[trial_period_days]"]).toBe("14");
    expect(monthly.payment_method_collection).toBe("always");
    expect(monthly.billing_address_collection).toBe("required");
    expect(monthly["consent_collection[terms_of_service]"]).toBe("required");
    expect(monthly["automatic_tax[enabled]"]).toBe("false");
    expect(monthly["metadata[entity]"]).toBe("RVP-LLC");
    expect(monthly["metadata[division]"]).toBe("DIV-CB");
    expect(monthly["metadata[store_id]"]).toBe("11111111-1111-4111-8111-111111111111");
    expect(monthly["metadata[plan_tier]"]).toBe("FOUNDER");
    expect(monthly["metadata[billing_interval]"]).toBe("MONTHLY");
    expect(monthly["subscription_data[metadata][division]"]).toBe("DIV-CB");
    expect(monthly.success_url).toBe("https://cypressbound.apps.grok.bot/?checkout=success");
    expect(monthly.cancel_url).toBe("https://cypressbound.apps.grok.bot/?checkout=canceled");
    expect(annual["metadata[billing_interval]"]).toBe("ANNUAL");
    expect(annual["line_items[0][price]"]).toBe("price_annual");
    expect(FOUNDER_MONTHLY_CENTS).toBe(4900);
    expect(FOUNDER_ANNUAL_CENTS).toBe(49900);
  });

  it("returns 401 without a store session and 503 when Stripe is unset", async () => {
    await ensureStoreReady();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_FOUNDER_MONTHLY;
    delete process.env.STRIPE_PRICE_FOUNDER_ANNUAL;
    const { POST } = await import("../src/app/api/v1/billing/checkout/route");
    const unsigned = await POST(new Request("http://127.0.0.1:43123/api/v1/billing/checkout", {
      method: "POST",
      headers: originHeaders({
        authorization: "Bearer not-a-token",
        "x-store-id": "11111111-1111-4111-8111-111111111111",
      }),
      body: JSON.stringify({ interval: "month" }),
    }));
    expect(unsigned.status).toBe(401);

    const storeId = await billingStore("founder-checkout-off", "user:founder-checkout-off");
    const token = await signAccessToken("user:founder-checkout-off", "sid-founder-checkout-off");
    const missing = await POST(new Request("http://127.0.0.1:43123/api/v1/billing/checkout", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": storeId,
      }),
      body: JSON.stringify({ interval: "month" }),
    }));
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({
      error: "STRIPE_CHECKOUT_NOT_CONFIGURED",
      message: "Online billing checkout opens once Stripe keys are connected.",
      configured: false,
    });
  });

  it("posts the founder monthly and annual checkout fields when keys are present", async () => {
    await ensureStoreReady();
    process.env.STRIPE_SECRET_KEY = "sk_test_founder";
    process.env.STRIPE_PRICE_FOUNDER_MONTHLY = "price_founder_month";
    process.env.STRIPE_PRICE_FOUNDER_ANNUAL = "price_founder_annual";
    const storeId = await billingStore("founder-checkout-on", "user:founder-checkout-on");
    const token = await signAccessToken("user:founder-checkout-on", "sid-founder-checkout-on");
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? "");
      expect(body).toContain("subscription_data%5Btrial_period_days%5D=14");
      expect(body).toContain("metadata%5Bentity%5D=RVP-LLC");
      expect(body).toContain("metadata%5Bdivision%5D=DIV-CB");
      expect(body).toContain(`metadata%5Bstore_id%5D=${storeId}`);
      return Response.json({ url: "https://checkout.stripe.com/c/pay/test", id: "cs_test" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("../src/app/api/v1/billing/checkout/route");
    const monthly = await POST(new Request("http://127.0.0.1:43123/api/v1/billing/checkout", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": storeId,
      }),
      body: JSON.stringify({ interval: "month" }),
    }));
    expect(monthly.status).toBe(200);
    expect(await monthly.json()).toMatchObject({ ok: true, live_charges: false });
    const monthlyBody = String(fetchMock.mock.calls[0]?.[1]?.body ?? "");
    expect(monthlyBody).toContain("price_founder_month");
    expect(monthlyBody).toContain("MONTHLY");

    const annual = await POST(new Request("http://127.0.0.1:43123/api/v1/billing/checkout", {
      method: "POST",
      headers: originHeaders({
        authorization: `Bearer ${token}`,
        "x-store-id": storeId,
      }),
      body: JSON.stringify({ interval: "year" }),
    }));
    expect(annual.status).toBe(200);
    const annualBody = String(fetchMock.mock.calls[1]?.[1]?.body ?? "");
    expect(annualBody).toContain("price_founder_annual");
    expect(annualBody).toContain("ANNUAL");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps founder webhook events and ignores a duplicate event id", async () => {
    await ensureStoreReady();
    const storeId = await billingStore("founder-webhook", "user:founder-webhook");
    const trialEnd = Math.floor(Date.now() / 1000) + 14 * 24 * 60 * 60;
    const completed = await ingestBillingWebhook(JSON.stringify({
      id: "evt_founder_checkout",
      type: "checkout.session.completed",
      data: {
        object: {
          customer: "cus_founder",
          subscription: "sub_founder",
          payment_status: "no_payment_required",
          trial_end: trialEnd,
          metadata: {
            store_id: storeId,
            plan_tier: "FOUNDER",
            billing_interval: "MONTHLY",
          },
        },
      },
    }), true);
    expect(completed.status).toBe("PROCESSED");
    const afterCheckout = await sqlOne<{
      plan_tier: string;
      billing_interval: string;
      billing_status: string;
      trial_ends_at: string | null;
    }>(
      `select plan_tier, billing_interval, billing_status, trial_ends_at::text
         from store_subscriptions where store_id = $1`,
      [storeId],
    );
    expect(afterCheckout).toMatchObject({
      plan_tier: "FOUNDER",
      billing_interval: "MONTHLY",
      billing_status: "TRIALING",
    });
    expect(afterCheckout?.trial_ends_at).toBeTruthy();

    const updated = await ingestBillingWebhook(JSON.stringify({
      id: "evt_founder_updated",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_founder",
          customer: "cus_founder",
          status: "active",
          trial_end: trialEnd,
          metadata: { store_id: storeId, plan_tier: "FOUNDER", billing_interval: "ANNUAL" },
          items: { data: [{ price: { id: "price_founder_annual", recurring: { interval: "year" } } }] },
        },
      },
    }), true);
    expect(updated.status).toBe("PROCESSED");
    expect(await sqlOne(
      `select plan_tier, billing_interval, billing_status from store_subscriptions where store_id = $1`,
      [storeId],
    )).toMatchObject({
      plan_tier: "FOUNDER",
      billing_interval: "ANNUAL",
      billing_status: "ACTIVE",
    });

    const failed = await ingestBillingWebhook(JSON.stringify({
      id: "evt_founder_failed",
      type: "invoice.payment_failed",
      data: { object: { customer: "cus_founder", metadata: { store_id: storeId } } },
    }), true);
    expect(failed.status).toBe("PROCESSED");
    expect(await sqlOne(
      `select plan_tier, billing_status from store_subscriptions where store_id = $1`,
      [storeId],
    )).toMatchObject({ plan_tier: "FOUNDER", billing_status: "PAST_DUE" });

    const deleted = await ingestBillingWebhook(JSON.stringify({
      id: "evt_founder_deleted",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_founder", customer: "cus_founder", status: "canceled", metadata: { store_id: storeId } } },
    }), true);
    expect(deleted.status).toBe("PROCESSED");
    expect(await sqlOne(
      `select plan_tier, billing_status, white_label_enabled, custom_domain_enabled
         from store_subscriptions where store_id = $1`,
      [storeId],
    )).toMatchObject({
      plan_tier: "PAUSED",
      billing_status: "CANCELED",
      white_label_enabled: false,
      custom_domain_enabled: false,
    });

    const duplicate = await ingestBillingWebhook(JSON.stringify({
      id: "evt_founder_deleted",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_founder", customer: "cus_founder", metadata: { store_id: storeId } } },
    }), true);
    expect(duplicate.alreadyProcessed).toBe(true);
  });
});
