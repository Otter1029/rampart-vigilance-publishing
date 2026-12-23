// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireStaffStore } from "@/lib/staff-store";
import { listOpenQuarantine, loadQuarantine } from "@/lib/webhook-quarantine";

export const dynamic = "force-dynamic";

async function requireManagerStore(request: Request, mutation = false) {
  const session = await requireStaffStore(request, mutation);
  if (session instanceof Response) return session;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can review quarantined webhooks." }, 403);
  return session;
}

export async function GET(request: Request) {
  const session = await requireManagerStore(request);
  if (session instanceof Response) return session;
  const events = await listOpenQuarantine();
  return json({
    events: events.map((event) => ({
      id: event.id,
      square_event_id: event.square_event_id,
      event_type: event.event_type,
      square_location_id: event.square_location_id,
      reason: event.reason,
      status: event.status,
      received_at: event.received_at,
    })),
  });
}

export async function POST(request: Request) {
  const session = await requireManagerStore(request, true);
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const id = text(body.id);
  if (!isUuid(id)) return json({ error: "Choose a quarantined webhook event." }, 400);
  const event = await loadQuarantine(id);
  if (!event || event.status !== "OPEN") return json({ error: "That quarantined event is no longer open." }, 404);

  const action = text(body.action).toLowerCase();
  if (action === "dismiss") {
    await sql(
      `update square_webhook_quarantine
          set status = 'DISMISSED', reviewed_by = $2, reviewed_at = now(), review_note = $3, updated_at = now()
        where id = $1`,
      [id, session.userSub, text(body.note) || "Dismissed after review"],
    );
    return json({ ok: true, status: "DISMISSED" });
  }
  if (action !== "map") return json({ error: "Choose map or dismiss." }, 400);

  if (event.square_location_id) {
    const owner = await sqlOne<{ id: string | null }>(
      `select app_private.store_id_for_square_location($1) as id`,
      [event.square_location_id],
    );
    if (owner?.id && owner.id !== session.storeId) {
      return json({ error: "That Square location belongs to another store." }, 403);
    }
  }

  await sql(
    `insert into square_webhook_events (
      store_id, square_event_id, event_type, square_location_id, signature_valid, payload
    ) values ($1,$2,$3,$4,true,$5::jsonb)
    on conflict (square_event_id) do nothing`,
    [session.storeId, event.square_event_id, event.event_type, event.square_location_id, JSON.stringify(event.payload ?? {})],
  );
  await sql(
    `update square_webhook_quarantine
        set status = 'MAPPED', mapped_store_id = $2, reviewed_by = $3, reviewed_at = now(),
            review_note = $4, updated_at = now()
      where id = $1`,
    [id, session.storeId, session.userSub, text(body.note) || "Mapped to this store"],
  );
  return json({ ok: true, status: "MAPPED", store_id: session.storeId });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
