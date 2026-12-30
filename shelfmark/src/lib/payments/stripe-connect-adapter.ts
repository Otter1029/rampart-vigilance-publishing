// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "../db";
import { runWithTenant } from "../tenant-context";
import { signStripePayload, verifyStripeSignature } from "../billing-webhook";
import { platformFeeCents, sandboxPaymentId, type CollectInPersonInput, type CreatePaymentInput, type DailySettlementSummary, type PaymentCaptureResult, type PaymentIntentResult, type PaymentProviderAdapter, type RefundInput, type RefundResult, type WebhookOutcome } from "./adapter";

function feeFor(input: CreatePaymentInput): number {
  return platformFeeCents(input.amountCents, input.platformFeeBps ?? 0, input.platformFeeFixedCts ?? 0);
}

export function stripeConnectWebhookSecret(): string {
  return process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() || process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
}

export function createSandboxConnectionToken(storeId: string, locationId: string | null): {
  secret: string;
  expires_at: number;
  sandbox: true;
  live_charges: false;
} {
  const expires = Math.floor(Date.now() / 1000) + 300;
  const secret = `pst_test_${storeId.replace(/-/g, "").slice(0, 12)}_${(locationId || "counter").slice(0, 16)}_${expires}`;
  return { secret, expires_at: expires, sandbox: true, live_charges: false };
}

export class StripeConnectTerminalAdapter implements PaymentProviderAdapter {
  readonly provider = "STRIPE_CONNECT" as const;

  async createPaymentIntent(input: CreatePaymentInput): Promise<PaymentIntentResult> {
    const fee = feeFor(input);
    const id = sandboxPaymentId("STRIPE_CONNECT", input.idempotencyKey);
    return {
      provider: "STRIPE_CONNECT",
      providerPaymentId: id,
      status: "AUTHORIZED",
      amountCents: input.amountCents,
      platformFeeCents: fee,
      clientSecret: `${id}_secret_sandbox`,
      sandbox: true,
      liveCharges: false,
    };
  }

  async collectInPersonPayment(input: CollectInPersonInput): Promise<PaymentCaptureResult> {
    const intent = await this.createPaymentIntent(input);
    return { ...intent, status: "CAPTURED" };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return {
      provider: "STRIPE_CONNECT",
      providerPaymentId: input.providerPaymentId,
      refundedCents: input.amountCents,
      sandbox: true,
      liveCharges: false,
    };
  }

  async reconcileDailySettlement(storeId: string, dateIso: string): Promise<DailySettlementSummary> {
    const rows = await sql<{ captured: string; refunded: string; fees: string }>(
      `select coalesce(sum(total_cents), 0)::text as captured,
              coalesce(sum(refunded_cents), 0)::text as refunded,
              coalesce(sum(platform_fee_cents), 0)::text as fees
         from payment_transactions
        where store_id = $1
          and provider = 'STRIPE_CONNECT'
          and status in ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
          and created_at::date = $2::date`,
      [storeId, dateIso],
    );
    const capturedCents = Number(rows[0]?.captured ?? 0);
    const refundedCents = Number(rows[0]?.refunded ?? 0);
    const feeCents = Number(rows[0]?.fees ?? 0);
    return {
      provider: "STRIPE_CONNECT",
      dateIso,
      capturedCents,
      refundedCents,
      feeCents,
      netCents: capturedCents - refundedCents - feeCents,
      sandbox: true,
    };
  }

  async verifyAndHandleWebhook(rawBody: string, signatureHeader: string): Promise<WebhookOutcome> {
    const secret = stripeConnectWebhookSecret();
    if (!secret) return { ok: false, status: 503, error: "STRIPE_CONNECT_WEBHOOK_NOT_CONFIGURED" };
    const verified = verifyStripeSignature(secret, rawBody, signatureHeader);
    if (!verified.ok) return { ok: false, status: 403, error: "STRIPE_SIGNATURE_INVALID" };
    let payload: { id?: unknown; type?: unknown; data?: { object?: { id?: unknown; metadata?: { store_id?: unknown } } } } = {};
    try {
      payload = JSON.parse(rawBody) as typeof payload;
    } catch {
      return { ok: false, status: 400, error: "Invalid JSON" };
    }
    if (typeof payload.id !== "string" || !payload.id) return { ok: false, status: 400, error: "Missing event id" };
    const eventKey = `connect:${payload.id}`;
    const claimed = await sqlOne<{ stripe_event_id: string }>(
      `insert into billing_webhook_events (stripe_event_id, event_type, status, payload_summary, processed_at)
       values ($1,$2,'PROCESSED',$3, now())
       on conflict (stripe_event_id) do nothing
       returning stripe_event_id`,
      [eventKey, typeof payload.type === "string" ? payload.type : "unknown", `connect ${payload.id}`.slice(0, 240)],
    );
    if (!claimed) return { ok: true, alreadyProcessed: true, eventId: payload.id, status: 200 };
    const objectId = typeof payload.data?.object?.id === "string" ? payload.data.object.id : "";
    if (objectId) {
      const target = await sqlOne<{ store_id: string; member_sub: string }>(
        `select store_id, member_sub from app_private.stripe_connect_payment_target($1)`,
        [objectId],
      );
      if (target) {
        await runWithTenant(
          { userSub: target.member_sub, storeId: target.store_id, role: "CLERK" },
          async () => {
            await sql(
              `update payment_transactions
                  set status = case when status = 'PENDING' then 'CAPTURED' else status end,
                      settled_at = coalesce(settled_at, now()),
                      updated_at = now()
                where store_id = $1 and provider = 'STRIPE_CONNECT' and provider_payment_id = $2`,
              [target.store_id, objectId],
            );
          },
        );
      }
    }
    return { ok: true, alreadyProcessed: false, eventId: payload.id, status: 200 };
  }
}

export { signStripePayload };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
