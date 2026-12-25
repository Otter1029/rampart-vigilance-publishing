// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { creditBalances, grantCredit } from "@/lib/crm";
import { requireWriter, withStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ buybackId: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { buybackId } = await context.params;
    if (!isUuid(buybackId)) return json({ error: "Trade-in batch not found." }, 404);
    const body = await readJson(request);
    const customerId = text(body.customer_id);
    if (!isUuid(customerId)) return json({ error: "Choose a customer before posting trade-in credit." }, 400);
    const batch = await sqlOne<{ id: string; payout_method: string; total_credit_cents: number; buyback_number: string }>(
      `select id, payout_method, total_credit_cents, buyback_number from buyback_transactions where store_id = $1 and id = $2`,
      [session.store.id, buybackId],
    );
    if (!batch) return json({ error: "Trade-in batch not found." }, 404);
    if (batch.payout_method !== "STORE_CREDIT" || batch.total_credit_cents <= 0) {
      return json({ error: "Only a store-credit trade-in can post to the trade-in bucket." }, 400);
    }
    await grantCredit({
      storeId: session.store.id,
      customerId,
      bucket: "TRADE_IN",
      entryType: "TRADE_IN_CREDIT",
      amountCents: batch.total_credit_cents,
      idempotencyKey: `buyback:${batch.id}`,
      actor: session.identity.sub,
      note: batch.buyback_number,
      buybackId: batch.id,
    });
    return json({ balances: await creditBalances(session.store.id, customerId) });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
