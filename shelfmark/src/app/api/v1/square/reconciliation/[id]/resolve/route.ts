// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { readJson, text, isUuid } from "@/lib/http";
import { resolveReconciliation } from "@/lib/square-recon";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const { id } = await context.params;
    const body = await readJson(request);
    const started = await beginIdempotency(request, session.store.id, session.identity.sub, { id, ...body });
    if (started instanceof Response) return started;
    if (started.replay) return started.replay;
    if (!isUuid(id)) {
      const failed = apiFail(request, 404, "NOT_FOUND", "That reconciliation row was not found.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
    const action = text(body.action);
    if (action !== "ACCEPT_SQUARE" && action !== "PUSH_CYPRESSBOUND" && action !== "DISMISS") {
      const failed = apiFail(request, 400, "VALIDATION_FAILED", "Choose accept Square, push CypressBound, or dismiss.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
    const result = await resolveReconciliation({
      storeId: session.store.id,
      id,
      actor: session.identity.sub,
      action,
      note: text(body.note) || undefined,
    });
    if (!result.ok) {
      const failed = apiFail(request, result.code === "ALREADY_RESOLVED" ? 409 : 404, result.code, "That reconciliation row could not be resolved.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
    const response = apiOk(request, { resolved: true }, 200, session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
