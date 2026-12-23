// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sql, sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const session = await requireApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
  if (started instanceof Response) return started;
  if (started.replay) return started.replay;
  const locationId = text(body.square_location_id);
  if (!locationId) {
    const failed = apiFail(request, 400, "LOCATION_INVALID", "Choose the Square location for this store.", session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
  }
  const claimed = await sqlOne<{ id: string }>(
    `select id from stores where square_location_id = $1 and id <> $2`,
    [locationId, session.store.id],
  );
  if (claimed) {
    const failed = apiFail(request, 409, "LOCATION_ALREADY_CLAIMED", "That Square location is already mapped to a store.", session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
  }
  await sql(`update stores set square_location_id = $2, updated_at = now() where id = $1`, [session.store.id, locationId]);
  const response = apiOk(request, { square_location_id: locationId }, 200, session.store.id);
  return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
