// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction } from "./db";
import { adjustQuantity } from "./inventory";
import { loadSquareConfig } from "./square";
import { queueReconciliation } from "./square-recon";

type Money = { amount?: number; currency?: string };

export const SQUARE_USD_ONLY = "Square amounts must be in USD.";

function assertSquareUsd(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const money = value as Money;
  if (typeof money.amount !== "number" || !Number.isFinite(money.amount)) return;
  const currency = typeof money.currency === "string" ? money.currency.trim().toUpperCase() : "";
  if (currency !== "USD") throw new Error(SQUARE_USD_ONLY);
}

export type SquareSaleLine = {
  variationId: string | null;
  title: string;
  sku: string | null;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function cents(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const amount = (value as Money).amount;
  return typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount) : 0;
}

function quantityOf(value: unknown): number {
  const qty = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isFinite(qty) || qty <= 0) return 1;
  return Math.max(1, Math.round(qty));
}

export function squareEventObject(payload: Record<string, unknown>): Record<string, unknown> {
  const data = asRecord(payload.data);
  return asRecord(data.object);
}

export function extractSquareLocationId(payload: Record<string, unknown>): string | null {
  const object = squareEventObject(payload);
  const counts = Array.isArray(object.inventory_counts) ? object.inventory_counts : [];
  const firstCount = asRecord(counts[0]);
  const payment = asRecord(object.payment);
  const refund = asRecord(object.refund);
  const order = asRecord(object.order);
  const orderCreated = asRecord(object.order_created);
  const orderUpdated = asRecord(object.order_updated);
  const candidates = [
    firstCount.location_id,
    payment.location_id,
    refund.location_id,
    order.location_id,
    orderCreated.location_id,
    orderUpdated.location_id,
    object.location_id,
  ];
  for (const value of candidates) {
    const location = textValue(value);
    if (location) return location;
  }
  return null;
}

export function squareOrderIdFromEvent(payload: Record<string, unknown>): string | null {
  const object = squareEventObject(payload);
  const order = asRecord(object.order);
  const created = asRecord(object.order_created);
  const updated = asRecord(object.order_updated);
  const payment = asRecord(object.payment);
  const refund = asRecord(object.refund);
  return textValue(order.id) || textValue(created.order_id) || textValue(updated.order_id) || textValue(payment.order_id) || textValue(refund.order_id);
}

function linesFromUnknown(value: unknown): SquareSaleLine[] {
  if (!Array.isArray(value)) return [];
  const lines: SquareSaleLine[] = [];
  for (const entry of value) {
    const row = asRecord(entry);
    const qty = quantityOf(row.quantity);
    const unit = cents(row.base_price_money) || cents(row.gross_sales_money) || cents(row.total_money);
    const total = cents(row.total_money) || cents(row.gross_sales_money) || unit * qty;
    lines.push({
      variationId: textValue(row.catalog_object_id),
      title: textValue(row.name) || "Square item",
      sku: textValue(row.sku),
      qty,
      unitPriceCents: unit,
      lineTotalCents: total,
    });
  }
  return lines;
}

function returnsFromUnknown(value: unknown): SquareSaleLine[] {
  if (!Array.isArray(value)) return [];
  const lines: SquareSaleLine[] = [];
  for (const entry of value) {
    const row = asRecord(entry);
    const nested = Array.isArray(row.return_line_items) ? row.return_line_items : [row];
    lines.push(...linesFromUnknown(nested));
  }
  return lines;
}

async function fetchSquareOrder(storeId: string, orderId: string): Promise<Record<string, unknown> | null> {
  const config = await loadSquareConfig(storeId);
  if (!config.accessToken) return null;
  const host = config.environment === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
  try {
    const response = await fetch(`${host}/v2/orders/${encodeURIComponent(orderId)}`, {
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        "square-version": "2025-10-16",
      },
    });
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { order?: Record<string, unknown> } | null;
    return payload?.order ?? null;
  } catch {
    return null;
  }
}

export async function saveSquareOrderSnapshot(storeId: string, payload: Record<string, unknown>): Promise<void> {
  const object = squareEventObject(payload);
  const order = asRecord(object.order);
  const orderId = squareOrderIdFromEvent(payload);
  if (!orderId) return;
  const lineItems = Array.isArray(order.line_items) ? order.line_items : [];
  const returns = Array.isArray(order.returns) ? order.returns : [];
  if (!lineItems.length && !returns.length) return;
  await sql(
    `insert into square_order_snapshots (store_id, square_order_id, line_items, returns, updated_at)
     values ($1,$2,$3::jsonb,$4::jsonb, now())
     on conflict (store_id, square_order_id) do update set
       line_items = case when excluded.line_items = '[]'::jsonb then square_order_snapshots.line_items else excluded.line_items end,
       returns = case when excluded.returns = '[]'::jsonb then square_order_snapshots.returns else excluded.returns end,
       updated_at = now()`,
    [storeId, orderId, JSON.stringify(lineItems), JSON.stringify(returns)],
  );
}

async function loadOrderDetails(storeId: string, payload: Record<string, unknown>): Promise<{ lines: SquareSaleLine[]; returns: SquareSaleLine[] }> {
  const object = squareEventObject(payload);
  const order = asRecord(object.order);
  let lines = linesFromUnknown(order.line_items);
  let returns = returnsFromUnknown(order.returns);
  const orderId = squareOrderIdFromEvent(payload);
  if (orderId && (!lines.length || !returns.length)) {
    const snapshot = await sqlOne<{ line_items: unknown; returns: unknown }>(
      `select line_items, returns from square_order_snapshots where store_id = $1 and square_order_id = $2`,
      [storeId, orderId],
    );
    if (!lines.length) lines = linesFromUnknown(snapshot?.line_items);
    if (!returns.length) returns = returnsFromUnknown(snapshot?.returns);
  }
  if (orderId && (!lines.length || !returns.length)) {
    const fetched = await fetchSquareOrder(storeId, orderId);
    if (fetched) {
      if (!lines.length) lines = linesFromUnknown(fetched.line_items);
      if (!returns.length) returns = returnsFromUnknown(fetched.returns);
      await sql(
        `insert into square_order_snapshots (store_id, square_order_id, line_items, returns, updated_at)
         values ($1,$2,$3::jsonb,$4::jsonb, now())
         on conflict (store_id, square_order_id) do update set
           line_items = excluded.line_items,
           returns = excluded.returns,
           updated_at = now()`,
        [storeId, orderId, JSON.stringify(fetched.line_items ?? []), JSON.stringify(fetched.returns ?? [])],
      );
    }
  }
  return { lines, returns };
}

async function matchCatalogItem(storeId: string, variationId: string | null): Promise<{ id: string; sku: string; title: string } | null> {
  if (!variationId) return null;
  return sqlOne<{ id: string; sku: string; title: string }>(
    `select id, sku, title from catalog_items where store_id = $1 and square_variation_id = $2 and archived_at is null`,
    [storeId, variationId],
  );
}

export async function recordSquareSale(storeId: string, payload: Record<string, unknown>): Promise<{ recorded: boolean; orderRef: string | null }> {
  const object = squareEventObject(payload);
  const payment = asRecord(object.payment && typeof object.payment === "object" ? object.payment : {});
  const status = textValue(payment.status) || textValue(payment.state) || "";
  if (status !== "COMPLETED") return { recorded: false, orderRef: null };
  const paymentId = textValue(payment.id);
  if (!paymentId) return { recorded: false, orderRef: null };

  const existing = await sqlOne<{ order_ref: string }>(
    `select order_ref from payment_transactions where store_id = $1 and provider = 'SQUARE' and provider_payment_id = $2`,
    [storeId, paymentId],
  );
  if (existing) return { recorded: false, orderRef: existing.order_ref };

  assertSquareUsd(payment.amount_money);
  assertSquareUsd(payment.total_money);
  assertSquareUsd(payment.tax_money);
  const total = Math.max(0, cents(payment.amount_money) || cents(payment.total_money));
  if (total < 1) return { recorded: false, orderRef: null };
  const tax = Math.min(total, Math.max(0, cents(payment.tax_money)));
  const subtotal = Math.max(0, total - tax);
  const orderRef = `SQ-${paymentId}`.slice(0, 80);
  const details = await loadOrderDetails(storeId, payload);
  const sourceLines = details.lines.length
    ? details.lines
    : [{
        variationId: null,
        title: "Square sale",
        sku: null,
        qty: 1,
        unitPriceCents: subtotal || total,
        lineTotalCents: subtotal || total,
      }];

  await withTransaction(async () => {
    const inserted = await sqlOne<{ id: string }>(
      `insert into payment_transactions (
         store_id, order_ref, idempotency_key, provider, provider_payment_id,
         subtotal_cents, tax_cents, total_cents, platform_fee_cents, status, settled_at, created_by
       ) values ($1,$2,$3,'SQUARE',$4,$5,$6,$7,0,'CAPTURED', now(), 'square-webhook')
       on conflict (store_id, idempotency_key) do nothing
       returning id`,
      [storeId, orderRef, `square-payment:${paymentId}`, paymentId, subtotal, tax, total],
    );
    if (!inserted) return;

    for (const line of sourceLines) {
      const item = await matchCatalogItem(storeId, line.variationId);
      let needsReview = !item;
      let reviewNote = item ? null : "This Square item is not linked to a CypressBound item yet.";
      if (item) {
        const next = await adjustQuantity(storeId, item.id, -line.qty);
        if (next === null) {
          needsReview = true;
          reviewNote = "Square sold this item, but CypressBound did not have enough stock to reduce the count.";
        } else {
          await sql(
            `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, actor_sub, notes)
             values ($1,$2,$3,$4,'SQUARE_SALE',$5,$6)`,
            [storeId, item.id, -line.qty, next, "square-webhook", orderRef],
          );
        }
      } else if (line.variationId) {
        await queueReconciliation({
          storeId,
          locationId: textValue(payment.location_id),
          variationId: line.variationId,
          reason: "UNMAPPED_VARIATION",
          webhookEventId: textValue(payload.event_id),
        });
      }
      await sql(
        `insert into sale_lines (
           store_id, order_ref, catalog_item_id, title, sku, qty, unit_price_cents, line_total_cents, needs_review, review_note
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          storeId,
          orderRef,
          item?.id ?? null,
          item?.title || line.title,
          item?.sku || line.sku,
          line.qty,
          line.unitPriceCents,
          line.lineTotalCents,
          needsReview,
          reviewNote,
        ],
      );
    }

    await sql(
      `insert into sale_receipts (store_id, order_ref, subtotal_cents, tax_cents, total_cents, cash_tendered_cents, change_due_cents, tenders_json)
       values ($1,$2,$3,$4,$5,0,0,$6::jsonb)
       on conflict (store_id, order_ref) do nothing`,
      [storeId, orderRef, subtotal, tax, total, JSON.stringify([{ provider: "SQUARE", amount_cents: total }])],
    );
  });

  return { recorded: true, orderRef };
}

function refundIsItemized(payload: Record<string, unknown>, returns: SquareSaleLine[]): boolean {
  const object = squareEventObject(payload);
  const refund = asRecord(object.refund);
  if (refund.restock === true) return true;
  if (Array.isArray(refund.line_items) && refund.line_items.length > 0) return true;
  if (returns.length > 0) return true;
  return false;
}

export async function recordSquareRefund(storeId: string, payload: Record<string, unknown>): Promise<{ recorded: boolean }> {
  const object = squareEventObject(payload);
  const refund = asRecord(object.refund && typeof object.refund === "object" ? object.refund : {});
  if (textValue(refund.status) !== "COMPLETED") return { recorded: false };
  const refundId = textValue(refund.id);
  const paymentId = textValue(refund.payment_id);
  if (!refundId || !paymentId) return { recorded: false };

  const already = await sqlOne<{ id: string }>(
    `select id from square_refunds where store_id = $1 and square_refund_id = $2`,
    [storeId, refundId],
  );
  if (already) return { recorded: false };

  const payment = await sqlOne<{ id: string; order_ref: string; total_cents: number; refunded_cents: number; status: string }>(
    `select id, order_ref, total_cents, refunded_cents, status
       from payment_transactions
      where store_id = $1 and provider = 'SQUARE' and provider_payment_id = $2`,
    [storeId, paymentId],
  );
  if (!payment) {
    throw new Error("Square refund arrived before the matching sale.");
  }

  assertSquareUsd(refund.amount_money);
  const amount = Math.max(0, cents(refund.amount_money));
  const details = await loadOrderDetails(storeId, payload);
  const refundLines = linesFromUnknown(refund.line_items);
  const itemized = refundIsItemized(payload, details.returns.length ? details.returns : refundLines);
  const restockLines = details.returns.length ? details.returns : refundLines;

  await withTransaction(async () => {
    const claimed = await sqlOne<{ id: string }>(
      `insert into square_refunds (store_id, square_refund_id, square_payment_id, order_ref, amount_cents, restocked)
       values ($1,$2,$3,$4,$5,false)
       on conflict (store_id, square_refund_id) do nothing
       returning id`,
      [storeId, refundId, paymentId, payment.order_ref, amount],
    );
    if (!claimed) return;

    const nextRefunded = Math.min(payment.total_cents, payment.refunded_cents + amount);
    const status = nextRefunded >= payment.total_cents ? "REFUNDED" : "PARTIALLY_REFUNDED";
    await sql(
      `update payment_transactions
          set refunded_cents = $3, status = $4, updated_at = now()
        where store_id = $1 and id = $2`,
      [storeId, payment.id, nextRefunded, status],
    );

    if (!itemized) return;

    let restocked = false;
    for (const line of restockLines) {
      const item = await matchCatalogItem(storeId, line.variationId);
      if (!item) continue;
      const saleLine = await sqlOne<{ id: string; qty: number; restocked_at: string | null }>(
        `select id, qty, restocked_at::text from sale_lines
          where store_id = $1 and order_ref = $2 and catalog_item_id = $3 and restocked_at is null
          order by created_at limit 1`,
        [storeId, payment.order_ref, item.id],
      );
      if (!saleLine) continue;
      const qty = Math.min(line.qty, saleLine.qty);
      const next = await adjustQuantity(storeId, item.id, qty);
      if (next === null) continue;
      await sql(
        `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, actor_sub, notes)
         values ($1,$2,$3,$4,'RETURN',$5,$6)`,
        [storeId, item.id, qty, next, "square-webhook", payment.order_ref],
      );
      await sql(`update sale_lines set restocked_at = now() where store_id = $1 and id = $2`, [storeId, saleLine.id]);
      restocked = true;
    }
    if (restocked) {
      await sql(`update square_refunds set restocked = true where store_id = $1 and id = $2`, [storeId, claimed.id]);
    }
  });

  return { recorded: true };
}

export async function linkSquareCatalogBySkuOrName(storeId: string): Promise<{ linked: number; skipped: number; detail: string }> {
  const config = await loadSquareConfig(storeId);
  if (!config.accessToken) {
    return { linked: 0, skipped: 0, detail: "Connect Square before matching items." };
  }
  const host = config.environment === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
  const response = await fetch(`${host}/v2/catalog/list?types=ITEM`, {
    headers: {
      authorization: `Bearer ${config.accessToken}`,
      "square-version": "2025-10-16",
    },
  });
  if (!response.ok) {
    return { linked: 0, skipped: 0, detail: "Square did not return the catalog." };
  }
  const payload = (await response.json().catch(() => null)) as {
    objects?: Array<{
      id?: string;
      item_data?: {
        name?: string;
        variations?: Array<{ id?: string; item_variation_data?: { sku?: string; name?: string } }>;
      };
    }>;
  } | null;
  const objects = payload?.objects ?? [];
  const local = await sql<{ id: string; sku: string; title: string; square_variation_id: string | null }>(
    `select id, sku, title, square_variation_id from catalog_items where store_id = $1 and archived_at is null`,
    [storeId],
  );
  let linked = 0;
  let skipped = 0;
  for (const object of objects) {
    const itemName = (object.item_data?.name || "").trim().toLowerCase();
    for (const variation of object.item_data?.variations ?? []) {
      const variationId = variation.id?.trim();
      if (!variationId) continue;
      const sku = variation.item_variation_data?.sku?.trim() || "";
      const already = local.find((item) => item.square_variation_id === variationId);
      if (already) {
        skipped += 1;
        continue;
      }
      const bySku = sku ? local.find((item) => !item.square_variation_id && item.sku === sku) : undefined;
      const byName = !bySku && itemName
        ? local.find((item) => !item.square_variation_id && item.title.trim().toLowerCase() === itemName)
        : undefined;
      const match = bySku || byName;
      if (!match) {
        skipped += 1;
        continue;
      }
      await sql(
        `update catalog_items
            set square_item_id = $3, square_variation_id = $4, square_synced_at = now(), updated_at = now()
          where store_id = $1 and id = $2 and square_variation_id is null`,
        [storeId, match.id, object.id ?? null, variationId],
      );
      match.square_variation_id = variationId;
      linked += 1;
    }
  }
  return {
    linked,
    skipped,
    detail: linked ? `Linked ${linked} item${linked === 1 ? "" : "s"} to Square.` : "No new Square matches were found.",
  };
}
