// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { readJson, text } from "@/lib/http";
import { activeSquareEnvironment, applySquareSync } from "@/lib/square-sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withApiSession(request, { mutation: true, roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const body = await readJson(request);
    const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
    if (started instanceof Response) return started;
    if (started.replay) return started.replay;
    if (body.confirm !== true) {
      const failed = apiFail(request, 400, "VALIDATION_FAILED", "Approve the dry-run before writing to Square.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
    const environment = await activeSquareEnvironment(session.store.id);
    if (environment === "PRODUCTION" && text(body.confirm_phrase) !== "PUSH TO SQUARE") {
      const failed = apiFail(request, 400, "VALIDATION_FAILED", "Type PUSH TO SQUARE to approve a production write.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
    try {
      const result = await applySquareSync({
        storeId: session.store.id,
        actor: session.identity.sub,
        environment,
        dryRunId: text(body.dry_run_id),
        dryRunHash: text(body.dry_run_hash),
        idempotencyKey: started.key,
      });
      const response = apiOk(request, result, 202, session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code: string }).code) : "INTERNAL_ERROR";
      const status = code === "STALE_DRY_RUN" || code === "TAX_NOT_MAPPED" ? 409 : 500;
      const failed = apiFail(request, status, code, code === "STALE_DRY_RUN" ? "The dry-run is stale. Preview again before approving." : "Square sync could not start.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
