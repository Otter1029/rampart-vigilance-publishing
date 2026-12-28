// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { STAFF_LINK_ORIGINS, staffLinkOrigin } from "./staff-origin";
import { clearTenantContext } from "./tenant-context";

export type FounderInterval = "month" | "year";

export const FOUNDER_MONTHLY_CENTS = 4900;
export const FOUNDER_ANNUAL_CENTS = 49900;

export function founderMonthlyPriceId(): string {
  return process.env.STRIPE_PRICE_FOUNDER_MONTHLY?.trim() ?? "";
}

export function founderAnnualPriceId(): string {
  return process.env.STRIPE_PRICE_FOUNDER_ANNUAL?.trim()
    || process.env.STRIPE_PRICE_FOUNDER_YEARLY?.trim()
    || "";
}

export function founderPriceId(interval: FounderInterval): string {
  return interval === "year" ? founderAnnualPriceId() : founderMonthlyPriceId();
}

export function stripeBillingConfigured(interval?: FounderInterval): boolean {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!secret) return false;
  if (!interval) return Boolean(founderMonthlyPriceId() && founderAnnualPriceId());
  return Boolean(founderPriceId(interval));
}

export function stripeBillingMode(): "live" | "test" | "unconfigured" {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!secret) return "unconfigured";
  return secret.startsWith("sk_live_") ? "live" : "test";
}

export function stripeWebhookSandbox(): boolean {
  return !(process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_"));
}

export function checkoutNotConfigured(): Response {
  return Response.json({
    error: "STRIPE_CHECKOUT_NOT_CONFIGURED",
    message: "Online billing checkout opens once Stripe keys are connected.",
    configured: false,
  }, { status: 503 });
}

export function checkoutReturnOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("host")?.split(",")[0]?.trim() || url.host;
  const proto = (request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "")).toLowerCase();
  const origin = `${proto}://${host}`;
  if (origin.startsWith("http://127.0.0.1:") || origin.startsWith("http://localhost:")) return origin;
  if ((STAFF_LINK_ORIGINS as readonly string[]).includes(origin)) return origin;
  return staffLinkOrigin();
}

export function founderCheckoutFields(input: {
  storeId: string;
  interval: FounderInterval;
  priceId: string;
  origin: string;
  customerId?: string;
  email?: string;
}): Record<string, string> {
  const billingInterval = input.interval === "year" ? "ANNUAL" : "MONTHLY";
  const fields: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": input.priceId,
    "line_items[0][quantity]": "1",
    "subscription_data[trial_period_days]": "14",
    payment_method_collection: "always",
    billing_address_collection: "required",
    "automatic_tax[enabled]": "false",
    client_reference_id: input.storeId,
    "metadata[entity]": "RVP-LLC",
    "metadata[division]": "DIV-CB",
    "metadata[store_id]": input.storeId,
    "metadata[plan_tier]": "FOUNDER",
    "metadata[billing_interval]": billingInterval,
    "subscription_data[metadata][entity]": "RVP-LLC",
    "subscription_data[metadata][division]": "DIV-CB",
    "subscription_data[metadata][store_id]": input.storeId,
    "subscription_data[metadata][plan_tier]": "FOUNDER",
    "subscription_data[metadata][billing_interval]": billingInterval,
    success_url: `${input.origin}/?checkout=success`,
    cancel_url: `${input.origin}/?checkout=canceled`,
  };
  if (process.env.STRIPE_REQUIRE_TOS_CONSENT !== "false") {
    fields["consent_collection[terms_of_service]"] = "required";
  }
  if (input.customerId) fields.customer = input.customerId;
  else if (input.email?.includes("@")) fields.customer_email = input.email;
  return fields;
}

async function stripeForm(path: string, fields: Record<string, string>): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number }> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(fields),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) return { ok: false, status: 502 };
  return { ok: true, body };
}

export async function createFounderCheckout(input: {
  storeId: string;
  interval: FounderInterval;
  email: string;
  request: Request;
}): Promise<Response> {
  if (!stripeBillingConfigured(input.interval)) return checkoutNotConfigured();
  clearTenantContext();
  const existing = await sqlOne<{ stripe_customer_id: string | null }>(
    `select stripe_customer_id from store_subscriptions where store_id = $1`,
    [input.storeId],
  );
  const fields = founderCheckoutFields({
    storeId: input.storeId,
    interval: input.interval,
    priceId: founderPriceId(input.interval),
    origin: checkoutReturnOrigin(input.request),
    customerId: existing?.stripe_customer_id ?? "",
    email: input.email,
  });

  const created = await stripeForm("checkout/sessions", fields);
  if (!created.ok) {
    return Response.json({ error: "Could not start founder checkout. Try again." }, { status: 502 });
  }
  const url = typeof created.body.url === "string" ? created.body.url : "";
  const customer = typeof created.body.customer === "string" ? created.body.customer : "";
  if (customer) {
    clearTenantContext();
    await sql(
      `update store_subscriptions
          set stripe_customer_id = coalesce(stripe_customer_id, $2), updated_at = now()
        where store_id = $1`,
      [input.storeId, customer],
    );
  }
  if (!url) return Response.json({ error: "Could not start founder checkout. Try again." }, { status: 502 });
  return Response.json({ ok: true, url, live_charges: false });
}

export async function createBillingPortal(storeId: string): Promise<Response> {
  if (!(process.env.STRIPE_SECRET_KEY?.trim())) return checkoutNotConfigured();
  clearTenantContext();
  const existing = await sqlOne<{ stripe_customer_id: string | null }>(
    `select stripe_customer_id from store_subscriptions where store_id = $1`,
    [storeId],
  );
  if (!existing?.stripe_customer_id) {
    return Response.json({ error: "This store does not have a billing customer yet.", setup_needed: true }, { status: 409 });
  }
  const created = await stripeForm("billing_portal/sessions", {
    customer: existing.stripe_customer_id,
    return_url: `${staffLinkOrigin()}/`,
  });
  if (!created.ok) {
    return Response.json({ error: "Could not open the billing portal. Try again." }, { status: 502 });
  }
  const url = typeof created.body.url === "string" ? created.body.url : "";
  if (!url) return Response.json({ error: "Could not open the billing portal. Try again." }, { status: 502 });
  return Response.json({ ok: true, url });
}

export async function loadBillingStatus(storeId: string): Promise<{
  configured: boolean;
  mode: "live" | "test" | "unconfigured";
  plan_tier: string;
  billing_interval: string | null;
  billing_status: string;
  trial_ends_at: string | null;
  prices: {
    monthly: { amount_cents: number; configured: boolean };
    annual: { amount_cents: number; configured: boolean };
  };
}> {
  const row = await sqlOne<{
    plan_tier: string;
    billing_interval: string | null;
    billing_status: string;
    trial_ends_at: string | null;
  }>(
    `select plan_tier, billing_interval, billing_status, trial_ends_at::text
       from store_subscriptions where store_id = $1`,
    [storeId],
  );
  const secret = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  return {
    configured: stripeBillingConfigured(),
    mode: stripeBillingMode(),
    plan_tier: row?.plan_tier ?? "TRIAL",
    billing_interval: row?.billing_interval ?? null,
    billing_status: row?.billing_status ?? "TRIALING",
    trial_ends_at: row?.trial_ends_at ?? null,
    prices: {
      monthly: { amount_cents: FOUNDER_MONTHLY_CENTS, configured: secret && Boolean(founderMonthlyPriceId()) },
      annual: { amount_cents: FOUNDER_ANNUAL_CENTS, configured: secret && Boolean(founderAnnualPriceId()) },
    },
  };
}
