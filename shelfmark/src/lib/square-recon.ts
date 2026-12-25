// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { writeLedger } from "./inventory";

export async function queueReconciliation(input: {
  storeId: string | null;
  catalogItemId?: string | null;
  locationId?: string | null;
  variationId?: string | null;
  cypressboundQty?: number | null;
  squareQty?: number | null;
  reason: "COUNT_DRIFT" | "UNMAPPED_LOCATION" | "UNMAPPED_VARIATION" | "DELIST_REQUIRED" | "WEBHOOK_CONFLICT";
  priority?: "LOW" | "NORMAL" | "HIGH";
  onlineChannel?: string | null;
  onlineSku?: string | null;
  webhookEventId?: string | null;
}): Promise<void> {
  const open = await sqlOne<{ id: string }>(
    `select id from square_reconciliation_queue
     where status = 'OPEN'
       and coalesce(store_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
       and reason = $2
       and coalesce(square_variation_id, '') = coalesce($3, '')
       and coalesce(catalog_item_id::text, '') = coalesce($4, '')
       and coalesce(online_channel, '') = coalesce($5, '')`,
    [input.storeId, input.reason, input.variationId ?? null, input.catalogItemId ?? null, input.onlineChannel ?? null],
  );
  if (open) {
    await sql(
      `update square_reconciliation_queue
       set square_qty = $2, cypressbound_qty = $3, detected_at = now(), webhook_event_id = coalesce($4, webhook_event_id)
       where id = $1`,
      [open.id, input.squareQty ?? null, input.cypressboundQty ?? null, input.webhookEventId ?? null],
    );
    return;
  }
  await sql(
    `insert into square_reconciliation_queue (
      store_id, catalog_item_id, square_location_id, square_variation_id, cypressbound_qty, square_qty,
      reason, priority, online_channel, online_sku, webhook_event_id
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      input.storeId,
      input.catalogItemId ?? null,
      input.locationId ?? null,
      input.variationId ?? null,
      input.cypressboundQty ?? null,
      input.squareQty ?? null,
      input.reason,
      input.priority ?? (input.reason === "DELIST_REQUIRED" ? "HIGH" : "NORMAL"),
      input.onlineChannel ?? null,
      input.onlineSku ?? null,
      input.webhookEventId ?? null,
    ],
  );
}

export async function reconcileInventoryCount(input: {
  storeId: string | null;
  locationId: string | null;
  variationId: string | null;
  quantity: number | null;
  state: string | null;
  referenceId: string | null;
  eventId: string;
}): Promise<void> {
  if (!input.storeId) {
    await queueReconciliation({
      storeId: null,
      locationId: input.locationId,
      variationId: input.variationId,
      squareQty: input.quantity,
      reason: "UNMAPPED_LOCATION",
      webhookEventId: input.eventId,
    });
    return;
  }
  if (input.referenceId) {
    const echo = await sqlOne<{ id: string }>(
      `select id from square_sync_runs where store_id = $1 and id::text = $2`,
      [input.storeId, input.referenceId],
    );
    if (echo) return;
  }
  if (input.state !== "IN_STOCK" || !input.variationId || input.quantity === null || !Number.isFinite(input.quantity)) return;
  const item = await sqlOne<{
    id: string;
    qty_on_hand: number;
    online_status: string;
    online_eligible: boolean;
    online_channels: string[] | null;
    online_sku: string | null;
  }>(
    `select id, qty_on_hand, online_status, online_eligible, online_channels, online_sku
     from catalog_items where store_id = $1 and square_variation_id = $2`,
    [input.storeId, input.variationId],
  );
  if (!item) {
    await queueReconciliation({
      storeId: input.storeId,
      locationId: input.locationId,
      variationId: input.variationId,
      squareQty: input.quantity,
      reason: "UNMAPPED_VARIATION",
      webhookEventId: input.eventId,
    });
    return;
  }
  if (item.qty_on_hand !== input.quantity) {
    await queueReconciliation({
      storeId: input.storeId,
      catalogItemId: item.id,
      locationId: input.locationId,
      variationId: input.variationId,
      cypressboundQty: item.qty_on_hand,
      squareQty: input.quantity,
      reason: "COUNT_DRIFT",
      webhookEventId: input.eventId,
    });
  }
  const listed = item.online_eligible && ["LISTED_LIVE", "APPROVED_FOR_UPLOAD", "FLAGGED_FOR_DRAFT", "DRAFT_READY"].includes(item.online_status);
  if (input.quantity === 0 && listed) {
    const channels = item.online_channels?.length ? item.online_channels : ["AMZ"];
    for (const channel of channels) {
      await queueReconciliation({
        storeId: input.storeId,
        catalogItemId: item.id,
        locationId: input.locationId,
        variationId: input.variationId,
        cypressboundQty: item.qty_on_hand,
        squareQty: 0,
        reason: "DELIST_REQUIRED",
        priority: "HIGH",
        onlineChannel: channel,
        onlineSku: item.online_sku,
        webhookEventId: input.eventId,
      });
    }
    await sql(`update catalog_items set online_status = 'DELIST_REQUIRED', updated_at = now() where store_id = $1 and id = $2`, [input.storeId, item.id]);
  }
}

export async function resolveReconciliation(input: {
  storeId: string;
  id: string;
  actor: string;
  action: "ACCEPT_SQUARE" | "PUSH_CYPRESSBOUND" | "DISMISS";
  note?: string;
}): Promise<{ ok: true } | { ok: false; code: string }> {
  const row = await sqlOne<{
    id: string;
    status: string;
    reason: string;
    catalog_item_id: string | null;
    square_qty: number | null;
    cypressbound_qty: number | null;
  }>(
    `select id, status, reason, catalog_item_id, square_qty, cypressbound_qty
     from square_reconciliation_queue where store_id = $1 and id = $2`,
    [input.storeId, input.id],
  );
  if (!row) return { ok: false, code: "NOT_FOUND" };
  if (row.status !== "OPEN") return { ok: false, code: "ALREADY_RESOLVED" };
  if (input.action === "ACCEPT_SQUARE" && row.catalog_item_id && row.square_qty !== null) {
    const item = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and id = $2`,
      [input.storeId, row.catalog_item_id],
    );
    if (item) {
      const delta = row.square_qty - item.qty_on_hand;
      await sql(`update catalog_items set qty_on_hand = $3, updated_at = now() where store_id = $1 and id = $2`, [
        input.storeId, row.catalog_item_id, row.square_qty,
      ]);
      if (delta !== 0) {
        await writeLedger({
          storeId: input.storeId,
          itemId: row.catalog_item_id,
          delta,
          after: row.square_qty,
          reason: "SQUARE_WEBHOOK_SYNC",
          actor: input.actor,
          notes: "Accepted Square count from reconciliation",
        });
      }
    }
  }
  const status = input.action === "ACCEPT_SQUARE"
    ? "RESOLVED_ACCEPT_SQUARE"
    : input.action === "PUSH_CYPRESSBOUND"
      ? "RESOLVED_PUSH_CYPRESSBOUND"
      : "DISMISSED";
  await sql(
    `update square_reconciliation_queue
     set status = $3, resolved_by = $4, resolved_at = now(), resolution_note = $5
     where store_id = $1 and id = $2`,
    [input.storeId, input.id, status, input.actor, input.note ?? null],
  );
  return { ok: true };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
