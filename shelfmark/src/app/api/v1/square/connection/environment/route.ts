// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sql } from "@/lib/db";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  const session = await requireApiSession(request, { mutation: true, roles: ["OWNER"] });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
  if (started instanceof Response) return started;
  if (started.replay) return started.replay;
  const environment = text(body.environment) === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
  if (environment === "PRODUCTION") {
    if (text(body.confirm_phrase) !== "ENABLE PRODUCTION" || process.env.SQUARE_PRODUCTION_ENABLED !== "true") {
      const denied = apiFail(request, 403, "PRODUCTION_NOT_ENABLED", "Production stays off until an owner confirms it and the environment flag is on.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, denied);
    }
  }
  await sql(`update store_settings set square_sync_environment = $2, updated_at = now() where store_id = $1`, [session.store.id, environment]);
  const response = apiOk(request, { environment }, 200, session.store.id);
  return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
