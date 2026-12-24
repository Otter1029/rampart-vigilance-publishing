// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { redeemCredit } from "./crm";
import { sql, sqlOne, withTransaction } from "./db";
import { redeemGiftCard, restoreGiftCard } from "./gift-cards";
import { adjustQuantity } from "./inventory";
import { paymentProviderFor } from "./payment-providers";
import { paymentAdapter, type TenderProvider } from "./payments";

export type CheckoutTender = {
  provider: TenderProvider;
  amount_cents: number;
  gift_card_code?: string;
  customer_id?: string;
  credit_bucket?: "TRADE_IN" | "LOYALTY_REWARD" | "COFFEE_PERK";
  external_auth_code?: string;
};

export type CheckoutItem = {
  catalog_item_id?: string;
  qty?: number;
};

export type PaymentTx = {
  id: string;
  order_ref: string;
  provider: TenderProvider;
  total_cents: number;
  platform_fee_cents: number;
  status: string;
  provider_payment_id: string | null;
  external_auth_code: string | null;
};

const TENDERS = new Set<TenderProvider>(["SQUARE", "STRIPE_CONNECT", "EXTERNAL_TERMINAL", "CLOVER_REST_PAY", "CASH", "GIFT_CARD", "STORE_CREDIT"]);

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

export async function checkoutSale(input: {
  storeId: string;
  actor: string;
  orderRef?: string;
  idempotencyKey: string;
  subtotalCents: number;
  taxCents: number;
  tenders: CheckoutTender[];
  items?: CheckoutItem[];
  giftCardSale?: boolean;
}): Promise<{ order_ref: string; transactions: PaymentTx[]; replayed: boolean }> {
  const subtotal = Math.round(input.subtotalCents);
  const tax = Math.round(input.taxCents);
  const total = subtotal + tax;
  if (subtotal < 0 || tax < 0 || total < 1) throw httpError("Checkout total must be at least 1 cent.", 400);
  if (!input.tenders.length) throw httpError("Add at least one tender.", 400);
  const tenderTotal = input.tenders.reduce((sum, tender) => sum + Math.round(tender.amount_cents), 0);
  if (tenderTotal !== total) throw httpError("Tender amounts must equal the sale total.", 400);

  const existing = await sql<PaymentTx>(
    `select id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code
       from payment_transactions
      where store_id = $1 and idempotency_key like $2
      order by created_at`,
    [input.storeId, `${input.idempotencyKey}:%`],
  );
  if (existing.length) {
    return { order_ref: existing[0]!.order_ref, transactions: existing, replayed: true };
  }

  const orderRef = (input.orderRef || `SALE-${randomUUID().slice(0, 8)}`).slice(0, 80);
  const stripeConfig = await paymentProviderFor(input.storeId, "STRIPE_CONNECT");
  const created: PaymentTx[] = [];
  let allocatedTax = 0;

  for (const [index, tender] of input.tenders.entries()) {
    if (!TENDERS.has(tender.provider)) throw httpError("Unknown tender type.", 400);
    const amount = Math.round(tender.amount_cents);
    if (amount < 1) throw httpError("Each tender needs an amount of at least 1 cent.", 400);
    const key = `${input.idempotencyKey}:${index}:${tender.provider}`;
    let providerPaymentId: string | null = null;
    let fee = 0;
    let auth = tender.external_auth_code?.slice(0, 64) || null;

    if (tender.provider === "GIFT_CARD") {
      if (!tender.gift_card_code) throw httpError("Gift card tender needs a code.", 400);
    } else if (tender.provider === "STORE_CREDIT") {
      if (!tender.customer_id) throw httpError("Store credit tender needs a customer.", 400);
      const redeemed = await redeemCredit({
        storeId: input.storeId,
        customerId: tender.customer_id,
        bucket: tender.credit_bucket ?? "TRADE_IN",
        amountCents: amount,
        idempotencyKey: `${key}:credit`,
        actor: input.actor,
      });
      if (!redeemed.ok) throw httpError(redeemed.error, 409);
    } else if (tender.provider === "CASH") {
      providerPaymentId = `cash_${key}`.slice(0, 80);
    } else {
      const adapter = paymentAdapter(tender.provider);
      const captured = await adapter.collectInPersonPayment({
        storeId: input.storeId,
        orderRef,
        amountCents: amount,
        idempotencyKey: key,
        platformFeeBps: tender.provider === "STRIPE_CONNECT" ? stripeConfig.platform_fee_bps : 0,
        platformFeeFixedCts: tender.provider === "STRIPE_CONNECT" ? stripeConfig.platform_fee_fixed_cts : 0,
        externalAuthCode: auth,
      });
      providerPaymentId = captured.providerPaymentId;
      fee = captured.platformFeeCents;
      auth = captured.externalAuthCode ?? auth;
    }

    const rowTax = index === input.tenders.length - 1 ? Math.max(0, tax - allocatedTax) : Math.min(amount, Math.round((tax * amount) / total));
    const rowSubtotal = amount - rowTax;
    allocatedTax += rowTax;

    const inserted = await sqlOne<PaymentTx>(
      `insert into payment_transactions (
         store_id, order_ref, idempotency_key, provider, provider_payment_id, external_auth_code,
         subtotal_cents, tax_cents, total_cents, platform_fee_cents, status, settled_at, created_by
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'CAPTURED', now(), $11)
       returning id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code`,
      [
        input.storeId,
        input.giftCardSale ? `GC-${orderRef}` : orderRef,
        key,
        tender.provider,
        providerPaymentId,
        auth,
        Math.max(0, rowSubtotal),
        Math.max(0, rowTax),
        amount,
        fee,
        input.actor,
      ],
    );
    if (!inserted) throw httpError("Could not record the payment.", 500);
    if (tender.provider === "GIFT_CARD" && tender.gift_card_code) {
      try {
        await redeemGiftCard({
          storeId: input.storeId,
          code: tender.gift_card_code,
          amountCents: amount,
          actor: input.actor,
          idempotencyKey: `${key}:redeem`,
          paymentTxId: inserted.id,
        });
      } catch (error) {
        await sql(
          `update payment_transactions set status = 'FAILED', updated_at = now() where store_id = $1 and id = $2`,
          [input.storeId, inserted.id],
        );
        throw error;
      }
    }
    created.push(inserted);
  }

  if (!input.giftCardSale) {
    for (const item of input.items ?? []) {
      if (!item.catalog_item_id) continue;
      const qty = Math.max(1, Math.round(item.qty ?? 1));
      const next = await adjustQuantity(input.storeId, item.catalog_item_id, -qty);
      if (next === null) throw httpError("Not enough stock for that checkout item.", 409);
    }
  }

  return { order_ref: created[0]?.order_ref ?? orderRef, transactions: created, replayed: false };
}

export async function refundPayment(input: {
  storeId: string;
  paymentId: string;
  amountCents: number;
  actor: string;
  idempotencyKey: string;
}): Promise<PaymentTx> {
  const amount = Math.round(input.amountCents);
  if (amount < 1) throw httpError("Refund amount must be at least 1 cent.", 400);
  return withTransaction(async (query) => {
    const rows = await query<PaymentTx & { refunded_cents: number }>(
      `select id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code, refunded_cents
         from payment_transactions
        where store_id = $1 and id = $2
        for update`,
      [input.storeId, input.paymentId],
    );
    const current = rows[0];
    if (!current) throw httpError("Payment not found.", 404);
    if (current.status === "REFUNDED" || current.status === "VOIDED" || current.status === "FAILED") {
      throw httpError("This payment cannot be refunded.", 409);
    }
    const nextRefunded = current.refunded_cents + amount;
    if (nextRefunded > current.total_cents) throw httpError("Refund exceeds the captured amount.", 409);
    if (current.provider === "SQUARE" || current.provider === "STRIPE_CONNECT" || current.provider === "EXTERNAL_TERMINAL" || current.provider === "CLOVER_REST_PAY") {
      await paymentAdapter(current.provider).refund({
        storeId: input.storeId,
        providerPaymentId: current.provider_payment_id || current.id,
        amountCents: amount,
        idempotencyKey: input.idempotencyKey,
      });
    }
    if (current.provider === "GIFT_CARD") {
      const ledger = await query<{ gift_card_id: string }>(
        `select gift_card_id from gift_card_ledger
          where store_id = $1 and payment_tx_id = $2 and event_type = 'REDEEM'
          order by created_at desc limit 1`,
        [input.storeId, current.id],
      );
      if (ledger[0]) {
        await restoreGiftCard({
          storeId: input.storeId,
          giftCardId: ledger[0].gift_card_id,
          amountCents: amount,
          actor: input.actor,
          idempotencyKey: `${input.idempotencyKey}:restore`,
          paymentTxId: current.id,
          query,
        });
      }
    }
    const status = nextRefunded === current.total_cents ? "REFUNDED" : "PARTIALLY_REFUNDED";
    const updated = await query<PaymentTx>(
      `update payment_transactions
          set refunded_cents = $3, status = $4, updated_at = now()
        where store_id = $1 and id = $2
        returning id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code`,
      [input.storeId, current.id, nextRefunded, status],
    );
    return updated[0]!;
  });
}

// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
