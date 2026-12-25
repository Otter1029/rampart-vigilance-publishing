// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { verifySquareSignature } from "@/lib/square";
import { ingestSquareLoyaltyEvent } from "@/lib/square-loyalty";
import { reconcileInventoryCount } from "@/lib/square-recon";
import {
  extractSquareLocationId,
  recordSquareRefund,
  recordSquareSale,
  saveSquareOrderSnapshot,
  squareEventObject,
} from "@/lib/square-sales";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function countQuantity(value: unknown): number | null {
  const qty = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(qty) ? qty : null;
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }

  const notificationUrl = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim() || "";
  if (!notificationUrl) {
    return Response.json({ error: "Square webhook notification URL is not configured" }, { status: 503 });
  }
  const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim() || "";
  if (!signatureKey) {
    return Response.json({ error: "Square webhook signature key is not configured" }, { status: 503 });
  }

  const signature = request.headers.get("x-square-hmacsha256-signature");
  if (!verifySquareSignature(signatureKey, notificationUrl, raw, signature)) {
    return Response.json({ error: "Signature not verified" }, { status: 403 });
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

  if (eventType.startsWith("customer.") || eventType === "catalog.version.updated") {
    return Response.json({ ok: true, ignored: true });
  }

  const locationId = extractSquareLocationId(payload);
  const quarantined = await sqlOne<{ quarantined: boolean }>(
    `select app_private.square_webhook_quarantined($1) as quarantined`,
    [eventId],
  );
  if (quarantined?.quarantined) return Response.json({ ok: true, duplicate: true, quarantined: true });

  const store = locationId
    ? await sqlOne<{ id: string }>(`select app_private.store_id_for_square_location($1) as id`, [locationId])
    : null;
  if (!store?.id) {
    const reason = !locationId ? "MALFORMED_ROUTING" : "UNMAPPED_LOCATION";
    await sql(
      `select app_private.quarantine_square_webhook($1,$2,$3,$4,$5::jsonb)`,
      [eventId, eventType, locationId, reason, raw],
    );
    return Response.json({ ok: true, quarantined: true, reason });
  }

  return runWithTenant({ userSub: "square-webhook", storeId: store.id, role: "SQUARE_WEBHOOK" }, async () => {
    const object = squareEventObject(payload);
    const counts = Array.isArray(object.inventory_counts) ? object.inventory_counts : [];
    const first = asRecord(counts[0]);
    const claimed = await sqlOne<{ id: string }>(
      `insert into square_webhook_events (
        store_id, square_event_id, event_type, square_location_id, catalog_object_id, inventory_state, quantity, signature_valid, payload
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
      on conflict (square_event_id) do nothing
      returning id`,
      [
        store.id,
        eventId,
        eventType,
        locationId,
        typeof first.catalog_object_id === "string" ? first.catalog_object_id : null,
        typeof first.state === "string" ? first.state : null,
        countQuantity(first.quantity),
        true,
        raw,
      ],
    );

    if (!claimed) {
      const existing = await sqlOne<{ processed_at: string | null }>(
        `select processed_at::text from square_webhook_events where square_event_id = $1`,
        [eventId],
      );
      if (existing?.processed_at) return Response.json({ ok: true, duplicate: true });
      if (!existing) return Response.json({ ok: true, duplicate: true });
    }

    try {
      if (eventType === "inventory.count.updated") {
        for (const entry of counts) {
          const count = asRecord(entry);
          const countLocation = typeof count.location_id === "string" ? count.location_id : locationId;
          if (countLocation && locationId && countLocation !== locationId) continue;
          await reconcileInventoryCount({
            storeId: store.id,
            locationId: countLocation,
            variationId: typeof count.catalog_object_id === "string" ? count.catalog_object_id : null,
            quantity: countQuantity(count.quantity),
            state: typeof count.state === "string" ? count.state : null,
            referenceId: typeof count.reference_id === "string" ? count.reference_id : null,
            eventId,
          });
        }
      } else if (eventType === "order.created" || eventType === "order.updated") {
        await saveSquareOrderSnapshot(store.id, payload);
      } else if (eventType === "payment.created" || eventType === "payment.updated") {
        await recordSquareSale(store.id, payload);
        await ingestSquareLoyaltyEvent(store.id, "payment.updated", payload);
      } else if (eventType === "refund.created" || eventType === "refund.updated") {
        await recordSquareRefund(store.id, payload);
        await ingestSquareLoyaltyEvent(store.id, "refund.updated", payload);
      } else {
        await ingestSquareLoyaltyEvent(store.id, eventType, payload);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Square webhook processing failed";
      await sql(`update square_webhook_events set process_error = $2 where square_event_id = $1`, [eventId, message]);
      return Response.json({ error: "Square webhook processing failed" }, { status: 500 });
    }

    await sql(
      `update square_webhook_events set processed_at = now(), process_error = null where square_event_id = $1`,
      [eventId],
    );
    return Response.json({ ok: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
