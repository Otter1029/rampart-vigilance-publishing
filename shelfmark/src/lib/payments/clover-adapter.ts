// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac, timingSafeEqual } from "node:crypto";
import { activeCloverDevice, markCloverPing } from "../clover-devices";
import { sql, sqlOne } from "../db";
import { runWithTenant } from "../tenant-context";
import {
  sandboxPaymentId,
  type CollectInPersonInput,
  type CreatePaymentInput,
  type DailySettlementSummary,
  type PaymentCaptureResult,
  type PaymentIntentResult,
  type PaymentProviderAdapter,
  type RefundInput,
  type RefundResult,
  type WebhookOutcome,
} from "./adapter";

export type CloverSaleResult = PaymentCaptureResult & {
  deviceSerial: string | null;
};

export type CloverPingResult = {
  ok: boolean;
  device_serial: string | null;
  environment: "SANDBOX" | "PRODUCTION";
  sandbox: true;
  live_charges: false;
};

function cloverWebhookSecret(): string {
  return process.env.CLOVER_WEBHOOK_SECRET?.trim() || "";
}

export function signCloverPayload(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function signCloverTimestampedPayload(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyCloverSignature(secret: string, rawBody: string, signatureHeader: string, nowMs = Date.now()): boolean {
  if (!secret || !signatureHeader) return false;
  const header = signatureHeader.trim();
  // Hosted Checkout sends Clover-Signature as t=<unix seconds>,v1=<hex HMAC of timestamp.body>.
  // Reject a signed timestamp more than 5 minutes from now so a captured request cannot be replayed.
  if (/(?:^|,)\s*t=\d+/.test(header) && /(?:^|,)\s*v1=/.test(header)) {
    const parts = Object.fromEntries(
      header.split(",").map((part) => {
        const [key, ...rest] = part.trim().split("=");
        return [key, rest.join("=")];
      }),
    );
    const timestamp = Number(parts.t);
    const givenHex = (parts.v1 || "").toLowerCase();
    if (!Number.isFinite(timestamp) || !givenHex) return false;
    if (Math.abs(nowMs / 1000 - timestamp) > 300) return false;
    const expected = Buffer.from(signCloverTimestampedPayload(secret, timestamp, rawBody), "utf8");
    const given = Buffer.from(givenHex, "utf8");
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
  // Clover REST Pay webhooks sign the raw body only and send that digest as hex.
  // The header has no timestamp field, and Clover does not document a timestamp
  // for this legacy format, so a replay window cannot be required here.
  // Hosted Checkout signatures above already require t= and reject a stale time.
  const expected = Buffer.from(signCloverPayload(secret, rawBody), "utf8");
  const given = Buffer.from(header.toLowerCase().replace(/^sha256=/, ""), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function cloverNetworkAllowed(): boolean {
  return process.env.CLOVER_LIVE_NETWORK === "1";
}

async function cloverFetch(
  environment: "SANDBOX" | "PRODUCTION",
  token: string,
  deviceSerial: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const host = environment === "PRODUCTION" ? "https://api.clover.com" : "https://apisandbox.dev.clover.com";
  return fetch(`${host}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "x-clover-device-id": deviceSerial,
      "x-pos-id": "CypressBound",
      ...(init.headers ?? {}),
    },
  });
}

async function cloverRequest(
  environment: "SANDBOX" | "PRODUCTION",
  token: string,
  deviceSerial: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  let response: Response;
  try {
    response = await cloverFetch(environment, token, deviceSerial, path, init);
  } catch {
    throw Object.assign(new Error("Clover could not complete that request."), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(new Error("Clover could not complete that request."), { status: 502 });
  }
  return response;
}

export class CloverRestPayAdapter implements PaymentProviderAdapter {
  readonly provider = "CLOVER_REST_PAY" as const;

  async createPaymentIntent(input: CreatePaymentInput): Promise<PaymentIntentResult> {
    const sale = await this.createSale(input);
    return sale;
  }

  async collectInPersonPayment(input: CollectInPersonInput): Promise<PaymentCaptureResult> {
    return this.createSale(input);
  }

  async createSale(input: CreatePaymentInput): Promise<CloverSaleResult> {
    const device = await activeCloverDevice(input.storeId);
    if (!device) {
      throw Object.assign(new Error("Pair a Clover REST Pay Display before taking this tender."), { status: 409 });
    }
    if (cloverNetworkAllowed() && device.token && device.environment === "PRODUCTION") {
      throw Object.assign(new Error("Live Clover charges stay gated until store-owner onboarding and go-live approval."), { status: 409 });
    }
    if (cloverNetworkAllowed() && device.token) {
      await cloverRequest(device.environment, device.token, device.device_serial, "/connect/v1/payments", {
        method: "POST",
        headers: { "idempotency-key": input.idempotencyKey },
        body: JSON.stringify({ amount: input.amountCents, externalPaymentId: input.orderRef }),
      });
    }
    return {
      provider: "CLOVER_REST_PAY",
      providerPaymentId: sandboxPaymentId("CLOVER_REST_PAY", input.idempotencyKey),
      status: "CAPTURED",
      amountCents: input.amountCents,
      platformFeeCents: 0,
      sandbox: true,
      liveCharges: false,
      deviceSerial: device.device_serial,
    };
  }

  async pollPaymentStatus(storeId: string, providerPaymentId: string): Promise<{ status: string; sandbox: true }> {
    const row = await sqlOne<{ status: string }>(
      `select status from payment_transactions
        where store_id = $1 and provider = 'CLOVER_REST_PAY' and provider_payment_id = $2
        limit 1`,
      [storeId, providerPaymentId],
    );
    return { status: row?.status ?? "PENDING", sandbox: true };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return this.voidOrRefund(input);
  }

  async voidOrRefund(input: RefundInput): Promise<RefundResult> {
    const device = await activeCloverDevice(input.storeId);
    if (cloverNetworkAllowed() && device?.token) {
      await cloverRequest(device.environment, device.token, device.device_serial, `/connect/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refunds`, {
        method: "POST",
        headers: { "idempotency-key": input.idempotencyKey },
        body: JSON.stringify({ amount: input.amountCents }),
      });
    }
    return {
      provider: "CLOVER_REST_PAY",
      providerPaymentId: input.providerPaymentId,
      refundedCents: input.amountCents,
      sandbox: true,
      liveCharges: false,
    };
  }

  async pingDevice(storeId: string): Promise<CloverPingResult> {
    const device = await activeCloverDevice(storeId);
    if (!device) {
      throw Object.assign(new Error("No active Clover REST Pay Display is paired for this store."), { status: 409 });
    }
    if (cloverNetworkAllowed() && device.token) {
      await cloverRequest(device.environment, device.token, device.device_serial, "/connect/v1/device/ping", {
        method: "POST",
        body: "{}",
      });
    }
    await markCloverPing(storeId, device.id);
    return {
      ok: true,
      device_serial: device.device_serial,
      environment: device.environment,
      sandbox: true,
      live_charges: false,
    };
  }

  async reconcileDailySettlement(storeId: string, dateIso: string): Promise<DailySettlementSummary> {
    const rows = await sql<{ captured: string; refunded: string }>(
      `select coalesce(sum(total_cents), 0)::text as captured,
              coalesce(sum(refunded_cents), 0)::text as refunded
         from payment_transactions
        where store_id = $1
          and provider = 'CLOVER_REST_PAY'
          and status in ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
          and created_at::date = $2::date`,
      [storeId, dateIso],
    );
    const capturedCents = Number(rows[0]?.captured ?? 0);
    const refundedCents = Number(rows[0]?.refunded ?? 0);
    return {
      provider: "CLOVER_REST_PAY",
      dateIso,
      capturedCents,
      refundedCents,
      feeCents: 0,
      netCents: capturedCents - refundedCents,
      sandbox: true,
    };
  }

  async verifyAndHandleWebhook(rawBody: string, signatureHeader: string): Promise<WebhookOutcome> {
    const secret = cloverWebhookSecret();
    if (!secret) return { ok: false, status: 503, error: "CLOVER_WEBHOOK_NOT_CONFIGURED" };
    if (!verifyCloverSignature(secret, rawBody, signatureHeader)) {
      return { ok: false, status: 403, error: "CLOVER_SIGNATURE_INVALID" };
    }
    let payload: {
      id?: unknown;
      type?: unknown;
      merchantId?: unknown;
      objectId?: unknown;
    } = {};
    try {
      payload = JSON.parse(rawBody) as typeof payload;
    } catch {
      return { ok: false, status: 400, error: "Invalid JSON" };
    }
    if (typeof payload.id !== "string" || !payload.id) return { ok: false, status: 400, error: "Missing event id" };
    const merchantId = typeof payload.merchantId === "string" ? payload.merchantId.trim() : "";
    if (!merchantId) return { ok: false, status: 400, error: "Missing merchant id" };
    const target = await sqlOne<{ store_id: string; member_sub: string }>(
      `select store_id, member_sub from app_private.clover_webhook_target($1)`,
      [merchantId],
    );
    if (!target?.store_id) return { ok: false, status: 404, error: "Clover merchant is not registered" };
    const claimed = await sqlOne<{ claimed: boolean }>(
      `select app_private.claim_clover_webhook_event($1, $2, $3, $4::jsonb) as claimed`,
      [payload.id, target.store_id, typeof payload.type === "string" ? payload.type : "unknown", rawBody],
    );
    if (!claimed?.claimed) return { ok: true, alreadyProcessed: true, eventId: payload.id, status: 200 };
    const objectId = typeof payload.objectId === "string" ? payload.objectId : "";
    const eventType = typeof payload.type === "string" ? payload.type.trim().toUpperCase() : "";
    const captureEvent = eventType === "PAYMENT" || eventType === "PAYMENT.CAPTURED" || eventType === "PAYMENT.SUCCEEDED" || eventType === "PAYMENT_CAPTURED" || eventType === "CAPTURED";
    if (objectId && captureEvent) {
      await runWithTenant(
        { userSub: target.member_sub, storeId: target.store_id, role: "CLERK" },
        async () => {
          await sql(
            `update payment_transactions
                set status = case when status = 'PENDING' then 'CAPTURED' else status end,
                    settled_at = coalesce(settled_at, now()),
                    updated_at = now()
              where store_id = $1 and provider = 'CLOVER_REST_PAY' and provider_payment_id = $2`,
            [target.store_id, objectId],
          );
        },
      );
    }
    await sql(`select app_private.mark_clover_webhook_processed($1)`, [payload.id]);
    return { ok: true, alreadyProcessed: false, eventId: payload.id, status: 200 };
  }
}
