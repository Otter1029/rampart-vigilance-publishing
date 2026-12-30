// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { queryOne, type SqlQuery } from "./db";

export type TransferCatalogRow = {
  id: string;
  store_id: string;
  item_type: string;
  sku: string;
  isbn_13: string | null;
  title: string;
  condition_grade: string | null;
  qty_on_hand: number;
  retail_price_cents: number | null;
  cost_cents: number | null;
};

export type TransferItemRow = {
  id: string;
  transfer_id: string;
  isbn: string | null;
  title: string;
  condition_code: string | null;
  qty: number;
  unit_cost_cents: number | null;
  received_qty: number;
  from_catalog_item_id: string | null;
  to_catalog_item_id: string | null;
  retail_price_cents: number | null;
  item_type: string | null;
  sku: string | null;
  shipped_qty: number;
};

export async function loadSenderCatalogItem(
  query: SqlQuery,
  storeId: string,
  itemId: string,
): Promise<TransferCatalogRow | null> {
  return queryOne<TransferCatalogRow>(
    query,
    `select id, store_id, item_type, sku, isbn_13, title, condition_grade, qty_on_hand, retail_price_cents, cost_cents
       from catalog_items
      where store_id = $1 and id = $2 and archived_at is null`,
    [storeId, itemId],
  );
}

export async function listTransferItems(query: SqlQuery, transferId: string): Promise<TransferItemRow[]> {
  return query<TransferItemRow>(
    `select id, transfer_id, isbn, title, condition_code, qty, unit_cost_cents, received_qty,
            from_catalog_item_id, to_catalog_item_id, retail_price_cents, item_type, sku, shipped_qty
       from inter_store_transfer_items
      where transfer_id = $1
      order by title, id`,
    [transferId],
  );
}

export async function adjustTransferQty(
  query: SqlQuery,
  input: { storeId: string; itemId: string; delta: number; actor: string; transferId: string; notes: string },
): Promise<number> {
  const row = await queryOne<{ qty: number }>(
    query,
    `select app_private.transfer_adjust_qty($1::uuid, $2::uuid, $3, $4, $5::uuid, $6) as qty`,
    [input.storeId, input.itemId, input.delta, input.actor, input.transferId, input.notes],
  );
  if (row?.qty == null) throw new Error("Could not update transfer stock.");
  return row.qty;
}

export async function receiveTransferQty(
  query: SqlQuery,
  input: { transferId: string; itemId: string; qty: number; actor: string },
): Promise<string> {
  const row = await queryOne<{ id: string }>(
    query,
    `select app_private.transfer_receive_qty($1::uuid, $2::uuid, $3, $4) as id`,
    [input.transferId, input.itemId, input.qty, input.actor],
  );
  if (!row?.id) throw new Error("Could not receive transfer stock.");
  return row.id;
}

export function transferErrorMessage(error: unknown): { message: string; status: number } {
  const text = error instanceof Error ? error.message : String(error);
  if (/TRANSFER_STOCK/.test(text)) return { message: "That quantity is more than the sending store has on hand.", status: 409 };
  if (/TRANSFER_OVER_RECEIVE/.test(text)) return { message: "Cannot receive more than the remaining transfer quantity.", status: 409 };
  if (/TRANSFER_FORBIDDEN/.test(text)) return { message: "Only an owner or manager can manage store groups and transfers.", status: 403 };
  if (/TRANSFER_ITEM|TRANSFER_QTY/.test(text)) return { message: "Send a valid transfer item and quantity.", status: 400 };
  return { message: error instanceof Error ? error.message : "Could not update the transfer.", status: 400 };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
