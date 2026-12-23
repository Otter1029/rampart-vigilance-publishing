// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { writeLedger } from "@/lib/inventory";
import { loadSquareConfig, verifySquareSignature } from "@/lib/square";
import { ingestSquareLoyaltyEvent } from "@/lib/square-loyalty";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const eventId = typeof payload.event_id === "string" ? payload.event_id : "";
  const eventType = typeof payload.type === "string" ? payload.type : "unknown";
  if (!eventId) return Response.json({ error: "Missing event id" }, { status: 400 });

  const data = payload.data && typeof payload.data === "object" ? (payload.data as Record<string, unknown>) : {};
  const object = data.object && typeof data.object === "object" ? (data.object as Record<string, unknown>) : {};
  const counts = Array.isArray(object.inventory_counts) ? object.inventory_counts : [];
  const first = counts[0] && typeof counts[0] === "object" ? (counts[0] as Record<string, unknown>) : {};
  const payment = object.payment && typeof object.payment === "object" ? (object.payment as Record<string, unknown>) : {};
  const order = object.order && typeof object.order === "object" ? (object.order as Record<string, unknown>) : {};
  const customer = object.customer && typeof object.customer === "object" ? (object.customer as Record<string, unknown>) : {};
  const locationId = [first.location_id, payment.location_id, order.location_id, object.location_id, customer.location_id]
    .find((value) => typeof value === "string") as string | undefined ?? null;
  const store = locationId
    ? await sqlOne<{ id: string }>(`select id from stores where square_location_id = $1`, [locationId])
    : null;
  const config = store ? await loadSquareConfig(store.id) : null;
  const signatureKey = config?.webhookKey || process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim() || "";
  const notificationUrl = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim() || new URL(request.url).toString();
  const signatureValid = signatureKey
    ? verifySquareSignature(signatureKey, notificationUrl, raw, request.headers.get("x-square-hmacsha256-signature"))
    : false;

  if (!signatureValid) {
    return Response.json({ error: "Signature not verified" }, { status: 403 });
  }

  const existing = await sqlOne(`select id from square_webhook_events where square_event_id = $1`, [eventId]);
  if (existing) return Response.json({ ok: true, duplicate: true });

  await sql(
    `insert into square_webhook_events (
      store_id, square_event_id, event_type, square_location_id, catalog_object_id, inventory_state, quantity, signature_valid, payload
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [
      store?.id ?? null,
      eventId,
      eventType,
      locationId,
      typeof first.catalog_object_id === "string" ? first.catalog_object_id : null,
      typeof first.state === "string" ? first.state : null,
      typeof first.quantity === "string" ? Number(first.quantity) : typeof first.quantity === "number" ? first.quantity : null,
      true,
      raw,
    ],
  );

  if (store && eventType === "inventory.count.updated" && first.state === "IN_STOCK" && typeof first.catalog_object_id === "string") {
    const qty = typeof first.quantity === "string" ? Number(first.quantity) : Number(first.quantity ?? NaN);
    const item = await sqlOne<{ id: string; qty_on_hand: number; online_status: string }>(
      `select id, qty_on_hand, online_status from catalog_items where store_id = $1 and square_variation_id = $2`,
      [store.id, first.catalog_object_id],
    );
    if (item && Number.isFinite(qty)) {
      const delta = qty - item.qty_on_hand;
      await sql(`update catalog_items set qty_on_hand = $3, updated_at = now() where store_id = $1 and id = $2`, [store.id, item.id, qty]);
      if (delta !== 0) {
        await writeLedger({
          storeId: store.id,
          itemId: item.id,
          delta,
          after: qty,
          reason: "SQUARE_WEBHOOK_SYNC",
          actor: "square",
        });
      }
      if (qty === 0 && item.online_status === "LISTED_LIVE") {
        await sql(`update catalog_items set online_status = 'DELIST_REQUIRED', updated_at = now() where store_id = $1 and id = $2`, [store.id, item.id]);
      }
    }
  }

  if (store && eventType !== "inventory.count.updated") {
    try {
      await ingestSquareLoyaltyEvent(store.id, eventType, payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Loyalty sync failed";
      await sql(`update square_webhook_events set process_error = $2 where square_event_id = $1`, [eventId, message]);
      return Response.json({ ok: true, processError: true });
    }
  }

  await sql(`update square_webhook_events set processed_at = now() where square_event_id = $1`, [eventId]);
  return Response.json({ ok: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
