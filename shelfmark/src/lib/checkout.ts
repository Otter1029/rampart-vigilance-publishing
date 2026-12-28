// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { grantCredit, redeemCredit } from "./crm";
import { sql, sqlOne, withTransaction } from "./db";
import { redeemGiftCard, restoreGiftCard } from "./gift-cards";
import { adjustQuantity } from "./inventory";
import { paymentProviderFor } from "./payment-providers";
import { paymentAdapter, type TenderProvider } from "./payments";
import { currentTenant } from "./tenant-context";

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
  title?: string;
  unit_price_cents?: number;
  gift_card?: boolean;
};

export type SaleReceipt = {
  order_ref: string;
  store_name: string;
  store_address: string;
  created_at: string;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  cash_tendered_cents: number;
  change_due_cents: number;
  tenders: Array<{ provider: string; amount_cents: number }>;
  lines: Array<{ catalog_item_id: string | null; title: string; sku: string | null; qty: number; unit_price_cents: number; line_total_cents: number }>;
  footer: string;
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

function httpError(message: string, status: number, code?: string): Error {
  return Object.assign(new Error(message), code ? { status, code } : { status });
}

function ownerOrManager(): boolean {
  const role = currentTenant()?.role;
  return role === "OWNER" || role === "CO_OWNER_MANAGER";
}

function catalogGiftCard(itemType: string): boolean {
  return itemType === "gift_card";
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
  cashTenderedCents?: number;
  changeDueCents?: number;
}): Promise<{ order_ref: string; transactions: PaymentTx[]; replayed: boolean; receipt: SaleReceipt | null }> {
  if (!input.tenders.length) throw httpError("Add at least one tender.", 400);
  return withTransaction(async () => checkoutSaleInTransaction(input));
}

async function checkoutSaleInTransaction(input: {
  storeId: string;
  actor: string;
  orderRef?: string;
  idempotencyKey: string;
  subtotalCents: number;
  taxCents: number;
  tenders: CheckoutTender[];
  items?: CheckoutItem[];
  giftCardSale?: boolean;
  cashTenderedCents?: number;
  changeDueCents?: number;
}): Promise<{ order_ref: string; transactions: PaymentTx[]; replayed: boolean; receipt: SaleReceipt | null }> {
  const existing = await sql<PaymentTx>(
    `select id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code
       from payment_transactions
      where store_id = $1 and idempotency_key like $2
      order by created_at`,
    [input.storeId, `${input.idempotencyKey}:%`],
  );
  if (existing.length) {
    return { order_ref: existing[0]!.order_ref, transactions: existing, replayed: true, receipt: await loadSaleReceipt(input.storeId, existing[0]!.order_ref) };
  }

  const prepared = await prepareSaleLines(input.storeId, input.items ?? [], input.giftCardSale === true);
  if (!prepared.length) throw httpError("Add at least one item.", 400);
  const subtotal = prepared.reduce((sum, line) => sum + line.line_total_cents, 0);
  if (Math.round(input.subtotalCents) !== subtotal) {
    throw httpError("Cart items must match the sale subtotal.", 400);
  }
  const store = await sqlOne<{ tax_rate_bps: number }>(`select tax_rate_bps from stores where id = $1`, [input.storeId]);
  const taxable = prepared.filter((line) => !line.giftCard).reduce((sum, line) => sum + line.line_total_cents, 0);
  const tax = Math.round((taxable * (store?.tax_rate_bps ?? 0)) / 10000);
  const giftCardOnly = prepared.every((line) => line.giftCard);
  const total = subtotal + tax;
  if (subtotal < 0 || tax < 0 || total < 1) throw httpError("Checkout total must be at least 1 cent.", 400);
  const tenderTotal = input.tenders.reduce((sum, tender) => sum + Math.round(tender.amount_cents), 0);
  if (tenderTotal !== total) throw httpError("Tender amounts must equal the sale total.", 400);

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
        giftCardOnly ? `GC-${orderRef}` : orderRef,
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

  const savedRef = created[0]?.order_ref ?? orderRef;
  if (!giftCardOnly) {
    for (const line of prepared) {
      if (!line.catalog_item_id || line.giftCard) continue;
      const next = await adjustQuantity(input.storeId, line.catalog_item_id, -line.qty);
      if (next === null) throw httpError("Not enough stock for that checkout item.", 409);
      await sql(
        `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, actor_sub, notes)
         values ($1,$2,$3,$4,'SALE_IN_STORE',$5,$6)`,
        [input.storeId, line.catalog_item_id, -line.qty, next, input.actor, savedRef],
      );
    }
    for (const line of prepared) {
      await sql(
        `insert into sale_lines (store_id, order_ref, catalog_item_id, title, sku, qty, unit_price_cents, line_total_cents)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [input.storeId, savedRef, line.catalog_item_id, line.title, line.sku, line.qty, line.unit_price_cents, line.line_total_cents],
      );
    }
  }

  const cashTendered = Math.max(0, Math.round(input.cashTenderedCents ?? 0));
  const cashApplied = input.tenders
    .filter((tender) => tender.provider === "CASH")
    .reduce((sum, tender) => sum + Math.round(tender.amount_cents), 0);
  const changeDue = cashApplied > 0 ? Math.max(0, cashTendered - cashApplied) : 0;
  await sql(
    `insert into sale_receipts (store_id, order_ref, subtotal_cents, tax_cents, total_cents, cash_tendered_cents, change_due_cents, tenders_json)
     values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     on conflict (store_id, order_ref) do update set
       subtotal_cents = excluded.subtotal_cents,
       tax_cents = excluded.tax_cents,
       total_cents = excluded.total_cents,
       cash_tendered_cents = excluded.cash_tendered_cents,
       change_due_cents = excluded.change_due_cents,
       tenders_json = excluded.tenders_json`,
    [
      input.storeId,
      savedRef,
      subtotal,
      tax,
      total,
      cashTendered,
      changeDue,
      JSON.stringify(input.tenders.map((tender) => ({ provider: tender.provider, amount_cents: Math.round(tender.amount_cents) }))),
    ],
  );

  return { order_ref: savedRef, transactions: created, replayed: false, receipt: await loadSaleReceipt(input.storeId, savedRef) };
}

async function prepareSaleLines(storeId: string, items: CheckoutItem[], giftCardSale: boolean) {
  const lines: Array<{ catalog_item_id: string | null; title: string; sku: string | null; qty: number; unit_price_cents: number; line_total_cents: number; giftCard: boolean }> = [];
  for (const item of items) {
    const qty = Math.max(1, Math.round(item.qty ?? 1));
    if (item.catalog_item_id) {
      const row = await sqlOne<{ id: string; title: string; sku: string; qty_on_hand: number; retail_price_cents: number | null; item_type: string }>(
        `select id, title, sku, qty_on_hand, retail_price_cents, item_type from catalog_items where store_id = $1 and id = $2 and archived_at is null for update`,
        [storeId, item.catalog_item_id],
      );
      if (!row) throw httpError("That checkout item is not in this store.", 404);
      if (row.qty_on_hand < qty) throw httpError("Not enough stock for that checkout item.", 409);
      const catalogPrice = row.retail_price_cents;
      if (catalogPrice == null || catalogPrice <= 0) {
        if (!ownerOrManager()) {
          throw httpError("Set a catalog price before selling this item.", 403, "CATALOG_ITEM_PRICE_NOT_SET");
        }
      }
      const unit = catalogPrice != null && catalogPrice > 0
        ? catalogPrice
        : Math.max(0, Math.round(item.unit_price_cents ?? 0));
      lines.push({
        catalog_item_id: row.id,
        title: row.title,
        sku: row.sku,
        qty,
        unit_price_cents: unit,
        line_total_cents: unit * qty,
        giftCard: catalogGiftCard(row.item_type),
      });
      continue;
    }
    const title = (item.title || "Misc item").slice(0, 180);
    const unit = Math.max(0, Math.round(item.unit_price_cents ?? 0));
    lines.push({
      catalog_item_id: null,
      title,
      sku: null,
      qty,
      unit_price_cents: unit,
      line_total_cents: unit * qty,
      giftCard: item.gift_card === true || giftCardSale,
    });
  }
  return lines;
}

export async function loadSaleReceipt(storeId: string, orderRef: string): Promise<SaleReceipt | null> {
  const receipt = await sqlOne<{
    order_ref: string;
    subtotal_cents: number;
    tax_cents: number;
    total_cents: number;
    cash_tendered_cents: number;
    change_due_cents: number;
    tenders_json: Array<{ provider: string; amount_cents: number }>;
    created_at: string;
  }>(
    `select order_ref, subtotal_cents, tax_cents, total_cents, cash_tendered_cents, change_due_cents, tenders_json, created_at::text
       from sale_receipts where store_id = $1 and order_ref = $2`,
    [storeId, orderRef],
  );
  if (!receipt) return null;
  const store = await sqlOne<{ display_name: string; address: string }>(
    `select display_name, address from stores where id = $1`,
    [storeId],
  );
  const branding = await sqlOne<{ receipt_footer: string | null }>(
    `select receipt_footer from store_branding where store_id = $1`,
    [storeId],
  ).catch(() => null);
  const lines = await sql<SaleReceipt["lines"][number]>(
    `select catalog_item_id, title, sku, qty, unit_price_cents, line_total_cents
       from sale_lines where store_id = $1 and order_ref = $2 order by created_at`,
    [storeId, orderRef],
  );
  return {
    order_ref: receipt.order_ref,
    store_name: store?.display_name || "Store",
    store_address: store?.address || "",
    created_at: receipt.created_at,
    subtotal_cents: receipt.subtotal_cents,
    tax_cents: receipt.tax_cents,
    total_cents: receipt.total_cents,
    cash_tendered_cents: receipt.cash_tendered_cents,
    change_due_cents: receipt.change_due_cents,
    tenders: Array.isArray(receipt.tenders_json) ? receipt.tenders_json : [],
    lines,
    footer: branding?.receipt_footer || "Thank you for shopping with us.",
  };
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
    const rows = await query<PaymentTx & { refunded_cents: number; idempotency_key: string }>(
      `select id, order_ref, provider, total_cents, platform_fee_cents, status, provider_payment_id, external_auth_code, refunded_cents, idempotency_key
         from payment_transactions
        where store_id = $1 and id = $2
        for update`,
      [input.storeId, input.paymentId],
    );
    const current = rows[0];
    if (!current) throw httpError("Payment not found.", 404);
    const prior = await query<{ payment_id: string; amount_cents: number }>(
      `select payment_id, amount_cents from payment_refund_requests
        where store_id = $1 and idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    if (prior[0]) {
      if (prior[0].payment_id !== input.paymentId || Number(prior[0].amount_cents) !== amount) {
        throw httpError("That refund key was already used.", 409);
      }
      return {
        id: current.id,
        order_ref: current.order_ref,
        provider: current.provider,
        total_cents: current.total_cents,
        platform_fee_cents: current.platform_fee_cents,
        status: current.status,
        provider_payment_id: current.provider_payment_id,
        external_auth_code: current.external_auth_code,
      };
    }
    if (current.status === "REFUNDED" || current.status === "VOIDED" || current.status === "FAILED") {
      throw httpError("This payment cannot be refunded.", 409);
    }
    await query(
      `insert into payment_refund_requests (store_id, idempotency_key, payment_id, amount_cents)
       values ($1,$2,$3,$4)`,
      [input.storeId, input.idempotencyKey, input.paymentId, amount],
    );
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
    if (current.provider === "STORE_CREDIT" && nextRefunded === current.total_cents) {
      const redeemed = await query<{ customer_id: string; credit_bucket: "TRADE_IN" | "LOYALTY_REWARD" | "COFFEE_PERK"; amount_cents: number }>(
        `select customer_id, credit_bucket, amount_cents from store_credit_ledger
          where store_id = $1 and idempotency_key = $2`,
        [input.storeId, `${current.idempotency_key}:credit`],
      );
      if (redeemed[0]) {
        await grantCredit({
          storeId: input.storeId,
          customerId: redeemed[0].customer_id,
          bucket: redeemed[0].credit_bucket,
          entryType: "REVERSAL",
          amountCents: Math.abs(Number(redeemed[0].amount_cents)),
          idempotencyKey: `${input.idempotencyKey}:credit-restore`,
          actor: input.actor,
          note: "Sale refund restored store credit",
        });
      }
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
