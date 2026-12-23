// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";
import { loadSquareConfig, verifySquareSignature } from "@/lib/square";
import { ingestSquareLoyaltyEvent } from "@/lib/square-loyalty";
import { reconcileInventoryCount } from "@/lib/square-recon";
import { quarantineSquareWebhook } from "@/lib/webhook-quarantine";

export const dynamic = "force-dynamic";

const MAX_BODY = 256_000;

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }
  const signature = request.headers.get("x-square-hmacsha256-signature");
  const notificationUrl = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim() || new URL(request.url).toString();
  const envKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim() || "";
  const storedKeys = envKey
    ? []
    : (await sql<{ square_webhook_signature_key: string | null }>(
      `select square_webhook_signature_key from store_settings where square_webhook_signature_key is not null`,
    )).map((row) => decryptSecret(row.square_webhook_signature_key)).filter((value): value is string => Boolean(value));
  const candidateKeys = envKey ? [envKey] : storedKeys;
  const verifiedEarly = candidateKeys.some((key) => verifySquareSignature(key, notificationUrl, raw, signature));
  if (!verifiedEarly) {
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
  const signatureKey = envKey || config?.webhookKey || "";
  const signatureValid = signatureKey
    ? verifySquareSignature(signatureKey, notificationUrl, raw, signature)
    : false;

  if (!signatureValid) {
    return Response.json({ error: "Signature not verified" }, { status: 403 });
  }

  const existing = await sqlOne(`select id from square_webhook_events where square_event_id = $1`, [eventId]);
  if (existing) return Response.json({ ok: true, duplicate: true });
  const quarantined = await sqlOne(`select id from square_webhook_quarantine where square_event_id = $1`, [eventId]);
  if (quarantined) return Response.json({ ok: true, duplicate: true, quarantined: true });

  if (!store) {
    const reason = !locationId ? "MALFORMED_ROUTING" : "UNMAPPED_LOCATION";
    await quarantineSquareWebhook({
      eventId,
      eventType,
      locationId,
      reason,
      payload,
    });
    return Response.json({ ok: true, quarantined: true, reason });
  }

  await sql(
    `insert into square_webhook_events (
      store_id, square_event_id, event_type, square_location_id, catalog_object_id, inventory_state, quantity, signature_valid, payload
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [
      store.id,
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

  if (eventType === "inventory.count.updated") {
    const qty = typeof first.quantity === "string" ? Number(first.quantity) : Number(first.quantity ?? NaN);
    await reconcileInventoryCount({
      storeId: store.id,
      locationId,
      variationId: typeof first.catalog_object_id === "string" ? first.catalog_object_id : null,
      quantity: Number.isFinite(qty) ? qty : null,
      state: typeof first.state === "string" ? first.state : null,
      referenceId: typeof first.reference_id === "string" ? first.reference_id : null,
      eventId,
    });
  }

  if (eventType !== "inventory.count.updated") {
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
