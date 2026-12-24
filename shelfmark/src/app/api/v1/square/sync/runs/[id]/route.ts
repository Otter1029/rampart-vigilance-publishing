// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { sqlOne } from "@/lib/db";
import { isUuid } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    return withApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] }, async (session) => {
    const { id } = await context.params;
    if (!isUuid(id)) return apiFail(request, 404, "NOT_FOUND", "That sync run was not found.", session.store.id);
    const run = await sqlOne(
      `select id, environment, run_kind, status, created_count, updated_count, skipped_count, error_count, summary_json, started_at, completed_at
       from square_sync_runs where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    if (!run) return apiFail(request, 404, "NOT_FOUND", "That sync run was not found.", session.store.id);
    return apiOk(request, run, 200, session.store.id);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
