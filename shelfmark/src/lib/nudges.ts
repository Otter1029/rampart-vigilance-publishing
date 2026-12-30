// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { estimateOnlineNet } from "./buyback";
import { sql } from "./db";

export type Nudge = {
  id: string;
  kind: "ONLINE_ELIGIBLE" | "LOW_STOCK" | "TRADE_IN_FALLBACK" | "REDEEM_CAP";
  title: string;
  detail: string;
  catalog_item_id?: string;
  channel?: string;
  sku?: string;
  shelf_bin?: string | null;
};

export function onlineEligibleNudge(item: {
  id: string;
  qty_on_hand: number;
  retail_price_cents: number | null;
  online_eligible: boolean;
  condition_grade: string | null;
  is_sample: boolean;
  online_channels?: string[] | null;
}): Nudge | null {
  if (item.is_sample || item.qty_on_hand <= 0 || item.online_eligible || item.condition_grade === "REJECT_DONATE") return null;
  if (item.retail_price_cents === null) return null;
  if (estimateOnlineNet(item.retail_price_cents) < 800) return null;
  return {
    id: `online-${item.id}`,
    kind: "ONLINE_ELIGIBLE",
    title: "Online eligible (≥ $8.00 net)",
    detail: "Estimated net stays at or above the $8.00 floor after fees and postage.",
    catalog_item_id: item.id,
    channel: item.online_channels?.[0] || "AMZ",
  };
}

export function lowStockNudge(item: {
  id: string;
  title: string;
  qty_on_hand: number;
  reorder_point: number | null;
  is_sample: boolean;
  wishlistCount?: number;
  sku?: string;
  shelf_bin?: string | null;
}): Nudge | null {
  if (item.is_sample) return null;
  const point = item.reorder_point ?? 1;
  if (item.qty_on_hand > point && !(item.qty_on_hand === 0 && (item.wishlistCount ?? 0) > 0)) return null;
  const wish = item.wishlistCount ?? 0;
  const copyTag = [item.sku, item.shelf_bin].filter(Boolean).join(" · ");
  return {
    id: `stock-${item.id}`,
    kind: "LOW_STOCK",
    title: wish > 0 ? `Reorder suggested — ${wish} on wishlist` : "Reorder suggested",
    detail: `${item.title}${copyTag ? ` (${copyTag})` : ""} is at or below the reorder point. Add it to a draft purchase order.`,
    catalog_item_id: item.id,
    sku: item.sku,
    shelf_bin: item.shelf_bin,
  };
}

export function tradeInFallbackNudge(listPriceAssumed: boolean): Nudge | null {
  if (!listPriceAssumed) return null;
  return {
    id: "trade-in-fallback",
    kind: "TRADE_IN_FALLBACK",
    title: "List price not found",
    detail: "Enter a list price before this book can be accepted. The $15.00 fallback is not a real price.",
  };
}

export function redeemCapNudge(amountCents: number, bucketCents: number): Nudge | null {
  if (amountCents <= bucketCents) return null;
  return {
    id: "redeem-cap",
    kind: "REDEEM_CAP",
    title: `Max $${(bucketCents / 100).toFixed(2)}`,
    detail: "Redeem stays blocked until the amount is within the selected bucket.",
  };
}

export async function loadStoreNudges(storeId: string): Promise<Nudge[]> {
  const items = await sql<{
    id: string;
    title: string;
    qty_on_hand: number;
    reorder_point: number | null;
    retail_price_cents: number | null;
    online_eligible: boolean;
    condition_grade: string | null;
    is_sample: boolean;
    online_channels: string[] | null;
    isbn_13: string | null;
    sku: string;
    shelf_bin: string | null;
  }>(
    `select id, title, qty_on_hand, reorder_point, retail_price_cents, online_eligible, condition_grade, is_sample, online_channels, isbn_13, sku, shelf_bin
     from catalog_items where store_id = $1 and archived_at is null and is_sample = false`,
    [storeId],
  );
  const wishes = await sql<{ isbn_13: string | null; n: string }>(
    `select isbn_13, count(*)::text as n from customer_wishlists
     where store_id = $1 and is_sample = false and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED')
     group by isbn_13`,
    [storeId],
  );
  const wishByIsbn = new Map(wishes.map((row) => [row.isbn_13, Number(row.n)]));
  const nudges: Nudge[] = [];
  for (const item of items) {
    const online = onlineEligibleNudge(item);
    if (online) nudges.push(online);
    const stock = lowStockNudge({ ...item, wishlistCount: item.isbn_13 ? wishByIsbn.get(item.isbn_13) ?? 0 : 0 });
    if (stock) nudges.push(stock);
  }
  return nudges;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
