// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireApiSession } from "@/lib/api-session";
import { apiOk } from "@/lib/api-v1";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireApiSession(request, { roles: ["OWNER", "CO_OWNER_MANAGER"] });
  if (session instanceof Response) return session;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "OPEN";
  const reason = url.searchParams.get("reason") || "";
  const rows = await sql(
    `select * from square_reconciliation_queue
     where store_id = $1 and status = $2 and ($3 = '' or reason = $3)
     order by case when reason = 'DELIST_REQUIRED' then 0 else 1 end, detected_at desc`,
    [session.store.id, status, reason],
  );
  return apiOk(request, { rows }, 200, session.store.id);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
