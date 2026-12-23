// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { BRAND } from "./brand";
import { sql, sqlOne, type SqlQuery } from "./db";

const run: SqlQuery = (text, params = []) => sql(text, params);

export async function nextCounter(storeId: string, name: string, query: SqlQuery = run): Promise<number> {
  const rows = await query<{ value: number }>(
    `insert into store_counters (store_id, name, value) values ($1, $2, 1)
     on conflict (store_id, name) do update set value = store_counters.value + 1
     returning value`,
    [storeId, name],
  );
  return rows[0]?.value ?? 1;
}

export async function allocateCode(
  storeId: string,
  counter: string,
  format: (n: number) => string,
  existsSql: string,
  query: SqlQuery = run,
): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = format(await nextCounter(storeId, counter, query));
    const found = await query(existsSql, [storeId, code]);
    if (!found[0]) return code;
  }
  throw new Error("Could not allocate a unique store number.");
}

export function yyyymm(date = new Date(), timeZone = "America/Chicago"): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}${month}`;
}

export function yymm(date = new Date(), timeZone = "America/Chicago"): string {
  return yyyymm(date, timeZone).slice(2);
}

export async function writeLedger(
  input: {
    storeId: string;
    itemId: string;
    delta: number;
    after: number;
    reason: string;
    actor: string;
    refTable?: string;
    refId?: string;
    notes?: string;
  },
  query: SqlQuery = run,
): Promise<void> {
  if (input.delta === 0) return;
  await query(
    `insert into inventory_ledger (store_id, catalog_item_id, qty_delta, qty_after, reason, source, actor_sub, ref_table, ref_id, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [input.storeId, input.itemId, input.delta, input.after, input.reason, BRAND.uiSource, input.actor, input.refTable ?? null, input.refId ?? null, input.notes ?? null],
  );
}

export async function matchWishlists(storeId: string, isbn13: string | null, title: string | null, query: SqlQuery = run) {
  if (isbn13) {
    const byIsbn = await query(
      `select id, request_id, request_type, customer_name, preferred_contact, title, status
       from customer_wishlists
       where store_id = $1 and isbn_13 = $2 and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')`,
      [storeId, isbn13],
    );
    if (byIsbn.length > 0) return byIsbn;
  }
  if (title && title.trim().length >= 3) {
    return query(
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

export async function flagWishlistMatches(
  storeId: string,
  itemId: string,
  matches: Array<{ id: string }>,
  query: SqlQuery = run,
): Promise<void> {
  for (const match of matches) {
    await query(
      `update customer_wishlists
       set status = 'ARRIVED_HOLD_SHELF', date_arrived = current_date, matched_catalog_item_id = $3, updated_at = now()
       where store_id = $1 and id = $2 and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')`,
      [storeId, match.id, itemId],
    );
  }
}

export async function duplicateCap(storeId: string, query: SqlQuery = run): Promise<number> {
  const rows = await query<{ buyback_duplicate_cap: number }>(
    `select buyback_duplicate_cap from store_settings where store_id = $1`,
    [storeId],
  );
  return rows[0]?.buyback_duplicate_cap ?? 2;
}

export async function onHandCopies(
  storeId: string,
  isbn13: string | null,
  title: string,
  query: SqlQuery = run,
): Promise<number> {
  const rows = await query<{ n: string }>(
    `select coalesce(sum(qty_on_hand),0)::text as n from catalog_items
     where store_id = $1 and qty_on_hand > 0 and archived_at is null
       and (($2::text is not null and isbn_13 = $2) or lower(title) = lower($3))`,
    [storeId, isbn13, title],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function adjustQuantity(
  storeId: string,
  itemId: string,
  delta: number,
  query: SqlQuery = run,
): Promise<number | null> {
  const rows = await query<{ qty_on_hand: number }>(
    `update catalog_items
     set qty_on_hand = qty_on_hand + $3, updated_at = now()
     where store_id = $1 and id = $2 and qty_on_hand + $3 >= 0
     returning qty_on_hand`,
    [storeId, itemId, delta],
  );
  return rows[0]?.qty_on_hand ?? null;
}

const CHANNEL_PREFIX: Record<string, string> = { AMZ: "amz", EBY: "eby", ABE: "abe" };

export async function allocateOnlineSku(storeId: string, channel: "AMZ" | "EBY" | "ABE", query: SqlQuery = run): Promise<string> {
  const stamp = yyyymm();
  return allocateCode(
    storeId,
    `${CHANNEL_PREFIX[channel]}-${stamp}`,
    (n) => `TPP-${channel}-${stamp}-${String(n).padStart(4, "0")}`,
    `select id from catalog_items where store_id = $1 and online_sku = $2`,
    query,
  );
}

export { sqlOne };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
