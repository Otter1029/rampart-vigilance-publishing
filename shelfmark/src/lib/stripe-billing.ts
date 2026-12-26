// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { staffLinkOrigin } from "./staff-origin";
import { clearTenantContext } from "./tenant-context";

export type FounderInterval = "month" | "year";

export function stripeBillingConfigured(interval?: FounderInterval): boolean {
  const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!secret) return false;
  if (!interval) {
    return Boolean(process.env.STRIPE_PRICE_FOUNDER_MONTHLY?.trim() && process.env.STRIPE_PRICE_FOUNDER_YEARLY?.trim());
  }
  const price = interval === "year"
    ? process.env.STRIPE_PRICE_FOUNDER_YEARLY?.trim()
    : process.env.STRIPE_PRICE_FOUNDER_MONTHLY?.trim();
  return Boolean(price);
}

function setupNeeded(): Response {
  return Response.json({
    error: "Founder checkout is not set up yet.",
    setup_needed: true,
  }, { status: 503 });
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
}): Promise<Response> {
  if (!stripeBillingConfigured(input.interval)) return setupNeeded();
  clearTenantContext();
  const price = input.interval === "year"
    ? process.env.STRIPE_PRICE_FOUNDER_YEARLY!.trim()
    : process.env.STRIPE_PRICE_FOUNDER_MONTHLY!.trim();
  const existing = await sqlOne<{ stripe_customer_id: string | null }>(
    `select stripe_customer_id from store_subscriptions where store_id = $1`,
    [input.storeId],
  );
  const origin = staffLinkOrigin();
  const fields: Record<string, string> = {
    mode: "subscription",
    success_url: `${origin}/?billing=success`,
    cancel_url: `${origin}/?billing=cancel`,
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    client_reference_id: input.storeId,
    "metadata[store_id]": input.storeId,
    "subscription_data[metadata][store_id]": input.storeId,
  };
  if (existing?.stripe_customer_id) fields.customer = existing.stripe_customer_id;
  else if (input.email.includes("@")) fields.customer_email = input.email;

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
  if (!(process.env.STRIPE_SECRET_KEY?.trim())) return setupNeeded();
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
