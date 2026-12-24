// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "../db";
import { loadSquareConfig } from "../square";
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

async function settlement(storeId: string, dateIso: string): Promise<DailySettlementSummary> {
  const rows = await sql<{ captured: string; refunded: string; fees: string }>(
    `select coalesce(sum(total_cents), 0)::text as captured,
            coalesce(sum(refunded_cents), 0)::text as refunded,
            coalesce(sum(platform_fee_cents), 0)::text as fees
       from payment_transactions
      where store_id = $1
        and provider = 'SQUARE'
        and status in ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
        and created_at::date = $2::date`,
    [storeId, dateIso],
  );
  const capturedCents = Number(rows[0]?.captured ?? 0);
  const refundedCents = Number(rows[0]?.refunded ?? 0);
  const feeCents = Number(rows[0]?.fees ?? 0);
  return {
    provider: "SQUARE",
    dateIso,
    capturedCents,
    refundedCents,
    feeCents,
    netCents: capturedCents - refundedCents - feeCents,
    sandbox: true,
  };
}

export class SquareAdapter implements PaymentProviderAdapter {
  readonly provider = "SQUARE" as const;

  async createPaymentIntent(input: CreatePaymentInput): Promise<PaymentIntentResult> {
    await loadSquareConfig(input.storeId);
    return {
      provider: "SQUARE",
      providerPaymentId: sandboxPaymentId("SQUARE", input.idempotencyKey),
      status: "AUTHORIZED",
      amountCents: input.amountCents,
      platformFeeCents: 0,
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
      provider: "SQUARE",
      providerPaymentId: input.providerPaymentId,
      refundedCents: input.amountCents,
      sandbox: true,
      liveCharges: false,
    };
  }

  async reconcileDailySettlement(storeId: string, dateIso: string): Promise<DailySettlementSummary> {
    return settlement(storeId, dateIso);
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
