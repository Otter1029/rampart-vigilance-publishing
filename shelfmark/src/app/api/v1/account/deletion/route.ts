// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiFail, apiOk } from "@/lib/api-v1";
import { beginIdempotency, finishIdempotency } from "@/lib/idempotency";
import { sql, sqlOne } from "@/lib/db";
import { readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireApiSession(request, { mutation: true });
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const started = await beginIdempotency(request, session.store.id, session.identity.sub, body);
  if (started instanceof Response) return started;
  if (started.replay) return started.replay;
  if (session.role === "OWNER") {
    const owners = await sqlOne<{ n: string }>(
      `select count(*)::text as n from store_memberships where store_id = $1 and role = 'OWNER'`,
      [session.store.id],
    );
    if (Number(owners?.n ?? 0) <= 1) {
      const blocked = apiFail(request, 409, "SOLE_OWNER", "Transfer ownership or request store closure before deleting the only owner account.", session.store.id);
      return finishIdempotency(session.store.id, session.identity.sub, request, started.key, blocked);
    }
  }
  await sql(
    `insert into account_deletion_requests (user_sub, store_id, status, note) values ($1,$2,'REQUESTED',$3)`,
    [session.identity.sub, session.store.id, "Account deletion requested from CypressBound."],
  );
  const response = apiOk(request, { status: "REQUESTED" }, 202, session.store.id);
  return finishIdempotency(session.store.id, session.identity.sub, request, started.key, response);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
