// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireStaffStore, type StaffStoreSession } from "@/lib/staff-store";
import { runWithTenant } from "@/lib/tenant-context";
import { listOpenQuarantine, loadQuarantine, quarantineVisibleToStore } from "@/lib/webhook-quarantine";

export const dynamic = "force-dynamic";

async function requireManagerStore(request: Request, mutation = false): Promise<StaffStoreSession | Response> {
  const session = await requireStaffStore(request, mutation);
  if (session instanceof Response) return session;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can review quarantined webhooks." }, 403);
  return session;
}

function withManagerTenant(session: StaffStoreSession, handler: () => Promise<Response>): Promise<Response> {
  return runWithTenant(
    { userSub: session.userSub, storeId: session.storeId, role: session.role },
    handler,
  );
}

export async function GET(request: Request) {
  const session = await requireManagerStore(request);
  if (session instanceof Response) return session;
  return withManagerTenant(session, async () => {
  const events = await listOpenQuarantine(session.storeId);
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
  });
}

export async function POST(request: Request) {
  const session = await requireManagerStore(request, true);
  if (session instanceof Response) return session;
  return withManagerTenant(session, async () => {
  const body = await readJson(request);
  const id = text(body.id);
  if (!isUuid(id)) return json({ error: "Choose a quarantined webhook event." }, 400);
  const event = await loadQuarantine(id, session.storeId);
  if (!event) {
    const hidden = await sqlOne<{ id: string; store_id: string | null; mapped_store_id: string | null }>(
      `select id, store_id, mapped_store_id from square_webhook_quarantine where id = $1`,
      [id],
    );
    if (hidden && !quarantineVisibleToStore(hidden, session.storeId, false)) {
      return json({ error: "That quarantined event is not available to this store." }, 403);
    }
    return json({ error: "That quarantined event is no longer open." }, 404);
  }
  if (event.status !== "OPEN") return json({ error: "That quarantined event is no longer open." }, 404);

  const action = text(body.action).toLowerCase();
  if (action === "dismiss") {
    const dismissed = await sqlOne<{ id: string }>(
      `update square_webhook_quarantine
          set status = 'DISMISSED', reviewed_by = $3, reviewed_at = now(), review_note = $4, updated_at = now()
        where id = $1
          and status = 'OPEN'
          and (
            store_id = $2
            OR mapped_store_id = $2
            OR (
              store_id IS NULL
              AND mapped_store_id IS NULL
              AND EXISTS (SELECT 1 FROM stores s WHERE s.id = $2 AND s.is_flagship = true)
            )
          )
        returning id`,
      [id, session.storeId, session.userSub, text(body.note) || "Dismissed after review"],
    );
    if (!dismissed) return json({ error: "That quarantined event is not available to this store." }, 403);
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

  const mapped = await sqlOne<{ id: string }>(
    `update square_webhook_quarantine
        set status = 'MAPPED', store_id = $2, mapped_store_id = $2, reviewed_by = $3, reviewed_at = now(),
            review_note = $4, updated_at = now()
      where id = $1
        and status = 'OPEN'
        and (
          store_id = $2
          OR mapped_store_id = $2
          OR (
            store_id IS NULL
            AND mapped_store_id IS NULL
            AND EXISTS (SELECT 1 FROM stores s WHERE s.id = $2 AND s.is_flagship = true)
          )
        )
      returning id`,
    [id, session.storeId, session.userSub, text(body.note) || "Mapped to this store"],
  );
  if (!mapped) return json({ error: "That quarantined event is not available to this store." }, 403);
  await sql(
    `insert into square_webhook_events (
      store_id, square_event_id, event_type, square_location_id, signature_valid, payload
    ) values ($1,$2,$3,$4,true,$5::jsonb)
    on conflict (square_event_id) do nothing`,
    [session.storeId, event.square_event_id, event.event_type, event.square_location_id, JSON.stringify(event.payload ?? {})],
  );
  return json({ ok: true, status: "MAPPED", store_id: session.storeId });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
