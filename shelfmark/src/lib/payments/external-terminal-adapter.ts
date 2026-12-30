// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "../db";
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
} from "./adapter";

export class ExternalTerminalAdapter implements PaymentProviderAdapter {
  readonly provider = "EXTERNAL_TERMINAL" as const;

  async createPaymentIntent(input: CreatePaymentInput): Promise<PaymentIntentResult> {
    return {
      provider: "EXTERNAL_TERMINAL",
      providerPaymentId: sandboxPaymentId("EXTERNAL_TERMINAL", input.idempotencyKey),
      status: "AUTHORIZED",
      amountCents: input.amountCents,
      platformFeeCents: 0,
      sandbox: true,
      liveCharges: false,
    };
  }

  async collectInPersonPayment(input: CollectInPersonInput): Promise<PaymentCaptureResult> {
    const intent = await this.createPaymentIntent(input);
    return {
      ...intent,
      status: "CAPTURED",
      externalAuthCode: input.externalAuthCode ?? null,
    };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    return {
      provider: "EXTERNAL_TERMINAL",
      providerPaymentId: input.providerPaymentId,
      refundedCents: input.amountCents,
      sandbox: true,
      liveCharges: false,
    };
  }

  async reconcileDailySettlement(storeId: string, dateIso: string): Promise<DailySettlementSummary> {
    const rows = await sql<{ captured: string; refunded: string }>(
      `select coalesce(sum(total_cents), 0)::text as captured,
              coalesce(sum(refunded_cents), 0)::text as refunded
         from payment_transactions
        where store_id = $1
          and provider = 'EXTERNAL_TERMINAL'
          and status in ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
          and created_at::date = $2::date`,
      [storeId, dateIso],
    );
    const capturedCents = Number(rows[0]?.captured ?? 0);
    const refundedCents = Number(rows[0]?.refunded ?? 0);
    return {
      provider: "EXTERNAL_TERMINAL",
      dateIso,
      capturedCents,
      refundedCents,
      feeCents: 0,
      netCents: capturedCents - refundedCents,
      sandbox: true,
    };
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
