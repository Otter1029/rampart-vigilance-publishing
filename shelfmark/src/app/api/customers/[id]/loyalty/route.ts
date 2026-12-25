// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { isUuid, json } from "@/lib/http";
import { withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
    const customer = await sqlOne<{ points_balance: number; lifetime_points: number; qualifying_spend_cents: number; current_tier_id: string | null }>(
      `select points_balance, lifetime_points, qualifying_spend_cents, current_tier_id
       from customers where store_id = $1 and id = $2 and merged_into_customer_id is null`,
      [session.store.id, id],
    );
    if (!customer) return json({ error: "Customer not found." }, 404);
    const tier = customer.current_tier_id
      ? await sqlOne(`select id, tier_name, rank, min_annual_spend_cents from loyalty_tiers where store_id = $1 and id = $2`, [session.store.id, customer.current_tier_id])
      : null;
    const next = tier
      ? await sqlOne(
          `select tier_name, min_annual_spend_cents from loyalty_tiers where store_id = $1 and is_active = true and rank > $2 order by rank limit 1`,
          [session.store.id, (tier as { rank: number }).rank],
        )
      : null;
    const ledger = await sqlOne<{ points_balance: string; qualifying_spend_cents: string }>(
      `select points_balance::text, qualifying_spend_cents::text from loyalty_points_balances where store_id = $1 and customer_id = $2`,
      [session.store.id, id],
    );
    return json({
      points_balance: Number(ledger?.points_balance ?? customer.points_balance),
      lifetime_points: customer.lifetime_points,
      qualifying_spend_cents: Number(ledger?.qualifying_spend_cents ?? customer.qualifying_spend_cents),
      tier,
      next_tier: next,
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
