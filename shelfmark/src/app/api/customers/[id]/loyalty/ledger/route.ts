// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json } from "@/lib/http";
import { requireStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
  const customer = await sqlOne(`select id from customers where store_id = $1 and id = $2`, [session.store.id, id]);
  if (!customer) return json({ error: "Customer not found." }, 404);
  const rows = await sql(
    `select id, entry_type, points_delta, qualifying_spend_cents, reason, occurred_at
     from loyalty_ledger where store_id = $1 and customer_id = $2
     order by occurred_at desc limit 50`,
    [session.store.id, id],
  );
  return json({ items: rows });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
