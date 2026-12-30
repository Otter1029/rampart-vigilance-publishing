// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { loadSaleReceipt, refundPayment, type SaleReceipt } from "./checkout";
import { sql, sqlOne } from "./db";
import { adjustQuantity } from "./inventory";

export type SaleSummary = {
  order_ref: string;
  created_at: string;
  total_cents: number;
  status: string;
  items: string;
  tenders: string;
  payment_ids: string[];
};

export async function listRecentSales(storeId: string): Promise<SaleSummary[]> {
  const rows = await sql<{
    order_ref: string;
    created_at: string;
    total_cents: number;
    status: string;
    payment_ids: string[];
    providers: string[];
  }>(
    `select order_ref,
            min(created_at)::text as created_at,
            sum(total_cents)::int as total_cents,
            case
              when bool_and(status = 'REFUNDED') then 'REFUNDED'
              when bool_or(status in ('REFUNDED', 'PARTIALLY_REFUNDED')) then 'PARTIALLY_REFUNDED'
              else 'CAPTURED'
            end as status,
            array_agg(id::text order by created_at) as payment_ids,
            array_agg(provider order by created_at) as providers
       from payment_transactions
      where store_id = $1
      group by order_ref
      order by min(created_at) desc
      limit 40`,
    [storeId],
  );
  const sales: SaleSummary[] = [];
  for (const row of rows) {
    const lines = await sql<{ title: string; qty: number; needs_review: boolean }>(
      `select title, qty, needs_review from sale_lines where store_id = $1 and order_ref = $2 order by created_at`,
      [storeId, row.order_ref],
    );
    sales.push({
      order_ref: row.order_ref,
      created_at: row.created_at,
      total_cents: row.total_cents,
      status: row.status,
      items: lines.length
        ? lines.map((line) => `${line.qty} × ${line.title}${line.needs_review ? " · needs review" : ""}`).join(", ")
        : "Counter sale",
      tenders: row.providers.join(", "),
      payment_ids: row.payment_ids,
    });
  }
  return sales;
}

export async function refundSale(input: {
  storeId: string;
  orderRef: string;
  actor: string;
  restock: boolean;
  idempotencyKey: string;
}): Promise<{ receipt: SaleReceipt | null; restocked: boolean }> {
  const payments = await sql<{ id: string; total_cents: number; refunded_cents: number; status: string }>(
    `select id, total_cents, refunded_cents, status
       from payment_transactions
      where store_id = $1 and order_ref = $2
      order by created_at`,
    [input.storeId, input.orderRef],
  );
  if (!payments.length) throw Object.assign(new Error("Sale not found."), { status: 404 });
  for (const [index, payment] of payments.entries()) {
    const remaining = payment.total_cents - payment.refunded_cents;
    if (remaining < 1 || payment.status === "REFUNDED" || payment.status === "VOIDED" || payment.status === "FAILED") continue;
    await refundPayment({
      storeId: input.storeId,
      paymentId: payment.id,
      amountCents: remaining,
      actor: input.actor,
      idempotencyKey: `${input.idempotencyKey}:${index}`,
    });
  }
  let restocked = false;
  if (input.restock) {
    const lines = await sql<{ id: string; catalog_item_id: string | null; qty: number; restocked_at: string | null }>(
      `select id, catalog_item_id, qty, restocked_at::text from sale_lines where store_id = $1 and order_ref = $2`,
      [input.storeId, input.orderRef],
    );
    for (const line of lines) {
      if (!line.catalog_item_id || line.restocked_at) continue;
      const next = await adjustQuantity(input.storeId, line.catalog_item_id, line.qty);
      if (next === null) continue;
      await sql(
        `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, actor_sub, notes)
         values ($1,$2,$3,$4,'RETURN',$5,$6)`,
        [input.storeId, line.catalog_item_id, line.qty, next, input.actor, input.orderRef],
      );
      await sql(`update sale_lines set restocked_at = now() where store_id = $1 and id = $2`, [input.storeId, line.id]);
      restocked = true;
    }
  }
  return { receipt: await loadSaleReceipt(input.storeId, input.orderRef), restocked };
}

export async function saleReceiptForStore(storeId: string, orderRef: string): Promise<SaleReceipt | null> {
  const exists = await sqlOne<{ order_ref: string }>(
    `select order_ref from payment_transactions where store_id = $1 and order_ref = $2 limit 1`,
    [storeId, orderRef],
  );
  if (!exists) return null;
  return loadSaleReceipt(storeId, orderRef);
}
