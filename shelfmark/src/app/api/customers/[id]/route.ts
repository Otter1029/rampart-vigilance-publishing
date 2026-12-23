// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { creditBalances } from "@/lib/crm";
import { requireStaff, requireWriter } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
  const customer = await sqlOne(
    `select c.*, t.tier_name, t.rank, t.min_annual_spend_cents, t.earn_multiplier_bps
     from customers c
     left join loyalty_tiers t on t.store_id = c.store_id and t.id = c.current_tier_id
     where c.store_id = $1 and c.id = $2 and c.merged_into_customer_id is null`,
    [session.store.id, id],
  );
  if (!customer) return json({ error: "Customer not found." }, 404);
  const next = await sqlOne(
    `select tier_name, min_annual_spend_cents from loyalty_tiers
     where store_id = $1 and is_active = true and rank > $2 order by rank limit 1`,
    [session.store.id, (customer as { rank: number | null }).rank ?? 0],
  );
  const balances = await creditBalances(session.store.id, id);
  const ledger = await sql(
    `select id, credit_bucket, entry_type, amount_cents, note, created_at
     from store_credit_ledger where store_id = $1 and customer_id = $2
     order by created_at desc limit 20`,
    [session.store.id, id],
  );
  const loyalty = await sql(
    `select id, entry_type, points_delta, qualifying_spend_cents, reason, occurred_at
     from loyalty_ledger where store_id = $1 and customer_id = $2
     order by occurred_at desc limit 20`,
    [session.store.id, id],
  );
  return json({ customer, nextTier: next, balances, ledger, loyalty });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
  const body = await readJson(request);
  const row = await sqlOne(
    `update customers set notes = coalesce($3, notes), display_name = coalesce(nullif($4, ''), display_name), updated_at = now()
     where store_id = $1 and id = $2 returning *`,
    [session.store.id, id, text(body.notes) || null, text(body.display_name)],
  );
  if (!row) return json({ error: "Customer not found." }, 404);
  return json({ customer: row });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
