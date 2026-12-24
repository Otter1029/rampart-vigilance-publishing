// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type PaymentProviderName = "SQUARE" | "STRIPE_CONNECT" | "EXTERNAL_TERMINAL" | "CLOVER_REST_PAY";
export type TenderProvider = PaymentProviderName | "CASH" | "GIFT_CARD" | "STORE_CREDIT";

export type CreatePaymentInput = {
  storeId: string;
  orderRef: string;
  amountCents: number;
  idempotencyKey: string;
  platformFeeBps?: number;
  platformFeeFixedCts?: number;
};

export type CollectInPersonInput = CreatePaymentInput & {
  externalAuthCode?: string | null;
};

export type RefundInput = {
  storeId: string;
  providerPaymentId: string;
  amountCents: number;
  idempotencyKey: string;
};

export type PaymentIntentResult = {
  provider: PaymentProviderName;
  providerPaymentId: string;
  status: "PENDING" | "AUTHORIZED" | "CAPTURED";
  amountCents: number;
  platformFeeCents: number;
  clientSecret?: string;
  sandbox: true;
  liveCharges: false;
};

export type PaymentCaptureResult = PaymentIntentResult & {
  status: "CAPTURED";
  externalAuthCode?: string | null;
};

export type RefundResult = {
  provider: PaymentProviderName;
  providerPaymentId: string;
  refundedCents: number;
  sandbox: true;
  liveCharges: false;
};

export type DailySettlementSummary = {
  provider: PaymentProviderName;
  dateIso: string;
  capturedCents: number;
  refundedCents: number;
  feeCents: number;
  netCents: number;
  sandbox: true;
};

export type WebhookOutcome = {
  ok: boolean;
  alreadyProcessed?: boolean;
  eventId?: string;
  status: number;
  error?: string;
};

export interface PaymentProviderAdapter {
  readonly provider: PaymentProviderName;
  createPaymentIntent(input: CreatePaymentInput): Promise<PaymentIntentResult>;
  collectInPersonPayment(input: CollectInPersonInput): Promise<PaymentCaptureResult>;
  refund(input: RefundInput): Promise<RefundResult>;
  reconcileDailySettlement(storeId: string, dateIso: string): Promise<DailySettlementSummary>;
  verifyAndHandleWebhook?(rawBody: string, signatureHeader: string): Promise<WebhookOutcome>;
}

export function platformFeeCents(totalCents: number, bps = 0, fixedCts = 0): number {
  const safeTotal = Math.max(0, Math.round(totalCents));
  const safeBps = Math.min(500, Math.max(0, Math.round(bps)));
  const safeFixed = Math.min(500, Math.max(0, Math.round(fixedCts)));
  return Math.round((safeTotal * safeBps) / 10000) + safeFixed;
}

export function sandboxPaymentId(provider: PaymentProviderName, idempotencyKey: string): string {
  const stamp = idempotencyKey.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "sandbox";
  return `${provider.toLowerCase()}_sandbox_${stamp}`;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
