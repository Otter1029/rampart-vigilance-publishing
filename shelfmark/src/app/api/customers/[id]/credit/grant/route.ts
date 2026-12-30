// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { isUuid, json, readJson, text, intOrNull } from "@/lib/http";
import { creditBalances, grantCredit } from "@/lib/crm";
import { requireIntentKey, requireManager, requireWriter, withStaff } from "@/lib/staff";
import type { CreditBucket } from "@/lib/loyalty-math";

export const dynamic = "force-dynamic";

const BUCKETS = new Set(["TRADE_IN", "LOYALTY_REWARD", "COFFEE_PERK"]);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    return withStaff(request, async (session) => {
    const blocked = requireWriter(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
    const body = await readJson(request);
    const bucket = text(body.credit_bucket) as CreditBucket;
    const amount = intOrNull(body.amount_cents) ?? 0;
    const entryType = text(body.entry_type) || (bucket === "TRADE_IN" ? "TRADE_IN_CREDIT" : bucket === "COFFEE_PERK" ? "FUNDRAISER_PERK" : "LOYALTY_REWARD");
    if (!BUCKETS.has(bucket) || amount <= 0) return json({ error: "Choose a credit bucket and an amount." }, 400);
    if (entryType === "ADJUSTMENT") {
      const manager = requireManager(session);
      if (manager) return manager;
    }
    const key = requireIntentKey(request);
    if (key instanceof Response) return key;
    await grantCredit({
      storeId: session.store.id,
      customerId: id,
      bucket,
      entryType,
      amountCents: amount,
      idempotencyKey: key,
      actor: session.identity.sub,
      note: text(body.note) || null,
      buybackId: text(body.buyback_transaction_id) || null,
    });
    return json({ balances: await creditBalances(session.store.id, id) });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
