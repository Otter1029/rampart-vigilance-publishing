// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sql, sqlOne } from "@/lib/db";
import { readJson } from "@/lib/http";
import { cancelStoreSubscriptionIfConfigured } from "@/lib/stripe-cancel";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withApiSession(request, { mutation: true, allowClosedStore: true }, async (session) => {
    const body = await readJson(request);
    const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
    if (started instanceof Response) return started;
    if (started.replay) return started.replay;
    const closedOwned = await sql<{ store_id: string }>(
      `select m.store_id
         from store_memberships m
         join stores s on s.id = m.store_id
        where m.user_sub = $1
          and m.role = 'OWNER'
          and s.closed_at is not null`,
      [session.identity.sub],
    );
    for (const row of closedOwned) {
      const canceled = await cancelStoreSubscriptionIfConfigured(row.store_id);
      if (!canceled.ok) {
        const failed = apiFail(request, 502, "STRIPE_CANCEL_FAILED", canceled.error, session.store.id);
        return finishIdempotency(session.store.id, session.identity.sub, request, started.key, failed);
      }
    }
    const result = await sqlOne<{ status: string; code: string | null }>(
      `select status, code from app_private.execute_account_deletion($1, $2)`,
      [session.identity.sub, session.store.id],
    );
    if (result?.status !== "COMPLETED") {
      const blocked = apiFail(
        request,
        409,
        result?.code || "SOLE_OWNER",
        "Assign another store owner before deleting your account.",
        session.store.id,
      );
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, blocked);
    }
    const response = apiOk(request, { status: "COMPLETED" }, 200, session.store.id);
    return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
