// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";

export async function nextCounter(storeId: string, name: string): Promise<number> {
  const row = await sqlOne<{ value: number }>(
    `insert into store_counters (store_id, name, value) values ($1, $2, 1)
     on conflict (store_id, name) do update set value = store_counters.value + 1
     returning value`,
    [storeId, name],
  );
  return row?.value ?? 1;
}

export async function allocateCode(
  storeId: string,
  counter: string,
  format: (n: number) => string,
  existsSql: string,
): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = format(await nextCounter(storeId, counter));
    const found = await sqlOne(existsSql, [storeId, code]);
    if (!found) return code;
  }
  throw new Error("Could not allocate a unique store number.");
}

export function yyyymm(date = new Date()): string {
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function yymm(date = new Date()): string {
  return `${String(date.getUTCFullYear()).slice(2)}${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function writeLedger(input: {
  storeId: string;
  itemId: string;
  delta: number;
  after: number;
  reason: string;
  actor: string;
  refTable?: string;
  refId?: string;
  notes?: string;
}): Promise<void> {
  if (input.delta === 0) return;
  await sql(
    `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, actor_sub, ref_table, ref_id, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [input.storeId, input.itemId, input.delta, input.after, input.reason, input.actor, input.refTable ?? null, input.refId ?? null, input.notes ?? null],
  );
}

export async function matchWishlists(storeId: string, isbn13: string | null, title: string | null) {
  if (isbn13) {
    const byIsbn = await sql(
      `select id, request_id, request_type, customer_name, preferred_contact, title, status
       from customer_wishlists
       where store_id = $1 and isbn_13 = $2 and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')`,
      [storeId, isbn13],
    );
    if (byIsbn.length > 0) return byIsbn;
  }
  if (title && title.trim().length >= 3) {
    return sql(
      `select id, request_id, request_type, customer_name, preferred_contact, title, status
       from customer_wishlists
       where store_id = $1 and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')
         and title ilike $2
       limit 5`,
      [storeId, `%${title.trim()}%`],
    );
  }
  return [];
}

export async function flagWishlistMatches(storeId: string, itemId: string, matches: Array<{ id: string }>): Promise<void> {
  for (const match of matches) {
    await sql(
      `update customer_wishlists
       set status = 'ARRIVED_HOLD_SHELF', date_arrived = current_date, matched_catalog_item_id = $3, updated_at = now()
       where store_id = $1 and id = $2 and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')`,
      [storeId, match.id, itemId],
    );
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
