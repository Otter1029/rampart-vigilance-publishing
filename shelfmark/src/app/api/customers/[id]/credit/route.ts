// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { isUuid, json } from "@/lib/http";
import { creditBalances } from "@/lib/crm";
import { requireStaff } from "@/lib/staff";
import { sqlOne } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
  const customer = await sqlOne(`select id from customers where store_id = $1 and id = $2 and merged_into_customer_id is null`, [session.store.id, id]);
  if (!customer) return json({ error: "Customer not found." }, 404);
  return json({ balances: await creditBalances(session.store.id, id) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
