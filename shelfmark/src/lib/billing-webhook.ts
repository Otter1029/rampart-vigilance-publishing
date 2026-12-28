// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql, sqlOne, withTransaction } from "./db";

const TOLERANCE_SECONDS = 300;
const STORE_ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function metadataStoreId(payload: Record<string, unknown>): { present: boolean; value: string; valid: boolean } {
  const data = asRecord(payload.data);
  const object = asRecord(data.object);
  const metadata = asRecord(object.metadata);
  if (typeof metadata.store_id !== "string" || metadata.store_id === "") {
    return { present: false, value: "", valid: true };
  }
  return { present: true, value: metadata.store_id, valid: STORE_ID_UUID.test(metadata.store_id) };
}

export type StripeSignatureResult = { ok: true; timestamp: number } | { ok: false; reason: string };

export function parseStripeSignature(header: string | null): { timestamp: number; signatures: string[] } | null {
  if (!header) return null;
  const parts = header.split(",").map((part) => part.trim()).filter(Boolean);
  let timestamp = 0;
  const signatures: string[] = [];
  for (const part of parts) {
    const [key, value] = part.split("=", 2);
    if (key === "t" && value) timestamp = Number(value);
    if (key === "v1" && value) signatures.push(value);
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0 || signatures.length === 0) return null;
  return { timestamp, signatures };
}

export function verifyStripeSignature(
  secret: string,
  rawBody: string,
  header: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): StripeSignatureResult {
  const parsed = parseStripeSignature(header);
  if (!parsed) return { ok: false, reason: "missing_signature" };
  if (Math.abs(nowSeconds - parsed.timestamp) > TOLERANCE_SECONDS) return { ok: false, reason: "timestamp_out_of_range" };
  const expected = createHmac("sha256", secret).update(`${parsed.timestamp}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const matched = parsed.signatures.some((signature) => {
    const got = Buffer.from(signature, "utf8");
    return got.length === expectedBuf.length && timingSafeEqual(got, expectedBuf);
  });
  return matched ? { ok: true, timestamp: parsed.timestamp } : { ok: false, reason: "signature_mismatch" };
}

export function signStripePayload(secret: string, rawBody: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

function summaryOf(payload: Record<string, unknown>): string {
  const type = typeof payload.type === "string" ? payload.type : "unknown";
  const id = typeof payload.id === "string" ? payload.id : "";
  return `${type}${id ? ` ${id}` : ""}`.slice(0, 240);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function unixIso(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

function billingIntervalOf(object: Record<string, unknown>): string | null {
  const metadata = asRecord(object.metadata);
  if (metadata.billing_interval === "ANNUAL" || metadata.billing_interval === "MONTHLY") {
    return metadata.billing_interval;
  }
  const items = asRecord(object.items);
  const rows = Array.isArray(items.data) ? items.data : [];
  for (const row of rows) {
    const item = asRecord(row);
    const price = asRecord(item.price);
    const recurring = asRecord(price.recurring);
    const plan = asRecord(item.plan);
    const raw = typeof recurring.interval === "string"
      ? recurring.interval
      : typeof plan.interval === "string"
        ? plan.interval
        : "";
    if (raw === "year") return "ANNUAL";
    if (raw === "month") return "MONTHLY";
  }
  return null;
}

function founderPriceIds(): string[] {
  return [
    process.env.STRIPE_PRICE_FOUNDER_MONTHLY?.trim() ?? "",
    process.env.STRIPE_PRICE_FOUNDER_ANNUAL?.trim() ?? "",
    process.env.STRIPE_PRICE_FOUNDER_YEARLY?.trim() ?? "",
  ].filter(Boolean);
}

function matchesFounder(object: Record<string, unknown>): boolean {
  const metadata = asRecord(object.metadata);
  if (metadata.plan_tier === "FOUNDER") return true;
  const prices = new Set(founderPriceIds());
  if (!prices.size) return false;
  const items = asRecord(object.items);
  const rows = Array.isArray(items.data) ? items.data : [];
  for (const row of rows) {
    const item = asRecord(row);
    const price = item.price;
    const id = typeof price === "string" ? price : typeof asRecord(price).id === "string" ? String(asRecord(price).id) : "";
    if (id && prices.has(id)) return true;
  }
  return false;
}

function subscriptionBillingStatus(status: string): string {
  if (status === "trialing") return "TRIALING";
  if (status === "active") return "ACTIVE";
  if (status === "past_due" || status === "unpaid") return "PAST_DUE";
  if (status === "paused") return "PAUSED";
  if (status === "canceled" || status === "incomplete_expired") return "CANCELED";
  return status ? status.toUpperCase() : "ACTIVE";
}

async function storeIdForEvent(payload: Record<string, unknown>): Promise<string | null> {
  const data = asRecord(payload.data);
  const object = asRecord(data.object);
  const metadata = asRecord(object.metadata);
  const storeId = typeof metadata.store_id === "string" ? metadata.store_id : "";
  if (storeId) {
    if (!STORE_ID_UUID.test(storeId)) return null;
    const row = await sqlOne<{ id: string }>(`select id from stores where id = $1`, [storeId]);
    if (row) return row.id;
  }
  const customer = typeof object.customer === "string" ? object.customer : "";
  if (customer) {
    const row = await sqlOne<{ store_id: string }>(
      `select store_id from store_subscriptions where stripe_customer_id = $1`,
      [customer],
    );
    if (row) return row.store_id;
  }
  const subscription = typeof object.subscription === "string"
    ? object.subscription
    : typeof object.id === "string" && String(payload.type ?? "").startsWith("customer.subscription")
      ? object.id
      : "";
  if (subscription) {
    const row = await sqlOne<{ store_id: string }>(
      `select store_id from store_subscriptions where stripe_subscription_id = $1`,
      [subscription],
    );
    if (row) return row.store_id;
  }
  return null;
}

export async function ingestBillingWebhook(rawBody: string, sandbox: boolean): Promise<{
  alreadyProcessed: boolean;
  status: "PROCESSED" | "IGNORED" | "FAILED";
  storeId: string | null;
  invalidStoreId?: boolean;
}> {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { alreadyProcessed: false, status: "FAILED", storeId: null };
  }
  const eventId = typeof payload.id === "string" ? payload.id : "";
  const eventType = typeof payload.type === "string" ? payload.type : "unknown";
  if (!eventId) return { alreadyProcessed: false, status: "FAILED", storeId: null };
  const claimedStore = metadataStoreId(payload);
  if (claimedStore.present && !claimedStore.valid) {
    return { alreadyProcessed: false, status: "FAILED", storeId: null, invalidStoreId: true };
  }

  try {
    return await withTransaction(async () => {
      const claimed = await sqlOne<{ id: string }>(
        `insert into billing_webhook_events (stripe_event_id, store_id, event_type, status, payload_summary, processed_at)
         values ($1, null, $2, 'IGNORED', $3, now())
         on conflict (stripe_event_id) do nothing
         returning id`,
        [eventId, eventType, `${sandbox ? "sandbox " : ""}${summaryOf(payload)}`],
      );
      if (!claimed) return { alreadyProcessed: true, status: "PROCESSED" as const, storeId: null };
      return recordBillingWebhook(payload, eventId, eventType, sandbox);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/duplicate|unique/i.test(message)) return { alreadyProcessed: true, status: "PROCESSED", storeId: null };
    throw error;
  }
}

async function recordBillingWebhook(
  payload: Record<string, unknown>,
  eventId: string,
  eventType: string,
  sandbox: boolean,
): Promise<{
  alreadyProcessed: boolean;
  status: "PROCESSED" | "IGNORED" | "FAILED";
  storeId: string | null;
}> {

  const storeId = await storeIdForEvent(payload);
  const data = asRecord(payload.data);
  const object = asRecord(data.object);
  const eventCreated = typeof payload.created === "number" && Number.isFinite(payload.created) ? Math.round(payload.created) : null;

  if (storeId && eventCreated) {
    const current = await sqlOne<{ last_stripe_event_created: string | number | null }>(
      `select last_stripe_event_created from store_subscriptions where store_id = $1 for update`,
      [storeId],
    );
    const lastCreated = current?.last_stripe_event_created == null ? null : Number(current.last_stripe_event_created);
    if (lastCreated && eventCreated < lastCreated) {
      await sql(
        `update billing_webhook_events
            set store_id = $2, status = 'IGNORED', processed_at = now()
          where stripe_event_id = $1`,
        [eventId, storeId],
      );
      return { alreadyProcessed: false, status: "IGNORED", storeId };
    }
  }

  if (storeId && (eventType === "invoice.paid" || eventType === "invoice.payment_succeeded")) {
    const invoiceId = typeof object.id === "string" ? object.id : eventId;
    const amount = typeof object.amount_paid === "number"
      ? object.amount_paid
      : typeof object.amount_due === "number"
        ? object.amount_due
        : 0;
    await sql(
      `insert into subscription_invoices (store_id, stripe_invoice_id, amount_cents, currency, status, period_start, period_end)
       values ($1,$2,$3,$4,$5, to_timestamp($6), to_timestamp($7))
       on conflict (stripe_invoice_id) do nothing`,
      [
        storeId,
        invoiceId,
        Math.max(0, Math.round(amount)),
        typeof object.currency === "string" ? object.currency : "usd",
        sandbox ? "SANDBOX_RECORDED" : "recorded",
        typeof object.period_start === "number" ? object.period_start : null,
        typeof object.period_end === "number" ? object.period_end : null,
      ],
    );
  }

  let checkoutRejected = false;
  if (storeId && eventType === "checkout.session.completed") {
    const customer = typeof object.customer === "string" ? object.customer : "";
    const subscription = typeof object.subscription === "string" ? object.subscription : "";
    const planTier = "FOUNDER";
    const interval = billingIntervalOf(object);
    const trialEndsAt = unixIso(object.trial_end);
    const paymentStatus = typeof object.payment_status === "string" ? object.payment_status : "";
    const trialActive = Boolean(trialEndsAt && Date.parse(trialEndsAt) > Date.now());
    if (paymentStatus !== "paid" && paymentStatus !== "no_payment_required") {
      checkoutRejected = true;
    } else {
    const billingStatus = paymentStatus === "no_payment_required" || trialActive ? "TRIALING" : "ACTIVE";
    await sql(
      `update store_subscriptions
          set stripe_customer_id = coalesce(nullif($2, ''), stripe_customer_id),
              stripe_subscription_id = coalesce(nullif($3, ''), stripe_subscription_id),
              plan_tier = $4,
              seat_limit = 5,
              billing_interval = coalesce($5, billing_interval),
              billing_status = $6,
              trial_ends_at = coalesce($7::timestamptz, trial_ends_at),
              updated_at = now()
        where store_id = $1`,
      [storeId, customer, subscription, planTier, interval, billingStatus, trialEndsAt],
    );
    }
  }

  if (storeId && (eventType === "customer.subscription.created" || eventType === "customer.subscription.updated" || eventType === "customer.subscription.deleted")) {
    const status = typeof object.status === "string" ? object.status.toLowerCase() : "";
    const customer = typeof object.customer === "string" ? object.customer : "";
    const subscription = typeof object.id === "string" ? object.id : "";
    const interval = billingIntervalOf(object);
    const trialEndsAt = unixIso(object.trial_end);
    if (eventType === "customer.subscription.deleted") {
      await sql(
        `update store_subscriptions
            set plan_tier = 'PAUSED',
                billing_status = 'CANCELED',
                white_label_enabled = false,
                custom_domain_enabled = false,
                stripe_customer_id = coalesce(nullif($2, ''), stripe_customer_id),
                stripe_subscription_id = coalesce(nullif($3, ''), stripe_subscription_id),
                billing_interval = coalesce($4, billing_interval),
                trial_ends_at = coalesce($5::timestamptz, trial_ends_at),
                updated_at = now()
          where store_id = $1`,
        [storeId, customer, subscription, interval, trialEndsAt],
      );
    } else {
      const billingStatus = subscriptionBillingStatus(status);
      const ended = status === "canceled" || status === "paused" || status === "incomplete_expired";
      const current = await sqlOne<{ plan_tier: string }>(
        `select plan_tier from store_subscriptions where store_id = $1`,
        [storeId],
      );
      const founder = matchesFounder(object) || current?.plan_tier === "FOUNDER";
      const nextTier = ended
        ? "PAUSED"
        : founder
          ? "FOUNDER"
          : current?.plan_tier === "PRO"
            ? "PRO"
            : "STANDARD";
      await sql(
        `update store_subscriptions
            set plan_tier = $2,
                seat_limit = case when $2 = 'PRO' then seat_limit when $2 = 'PAUSED' then seat_limit else 5 end,
                billing_status = $3,
                billing_interval = coalesce($4, billing_interval),
                trial_ends_at = coalesce($5::timestamptz, trial_ends_at),
                white_label_enabled = case when $2 = 'PAUSED' then false else white_label_enabled end,
                custom_domain_enabled = case when $2 = 'PAUSED' then false else custom_domain_enabled end,
                stripe_customer_id = coalesce(nullif($6, ''), stripe_customer_id),
                stripe_subscription_id = coalesce(nullif($7, ''), stripe_subscription_id),
                updated_at = now()
          where store_id = $1`,
        [storeId, nextTier, billingStatus, interval, trialEndsAt, customer, subscription],
      );
    }
  }

  if (storeId && eventType === "invoice.payment_failed") {
    await sql(
      `update store_subscriptions
          set billing_status = 'PAST_DUE', updated_at = now()
        where store_id = $1`,
      [storeId],
    );
  }

  if (storeId && eventCreated && !checkoutRejected) {
    await sql(
      `update store_subscriptions
          set last_stripe_event_created = greatest(coalesce(last_stripe_event_created, 0), $2),
              updated_at = now()
        where store_id = $1`,
      [storeId, eventCreated],
    );
  }

  const status = storeId && !checkoutRejected ? "PROCESSED" : "IGNORED";
  await sql(
    `update billing_webhook_events
        set store_id = $2, status = $3, payload_summary = $4, processed_at = now()
      where stripe_event_id = $1`,
    [eventId, storeId, status, `${sandbox ? "sandbox " : ""}${summaryOf(payload)}`],
  );
  return { alreadyProcessed: false, status, storeId };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
