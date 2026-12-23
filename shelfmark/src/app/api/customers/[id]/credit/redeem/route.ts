// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { isUuid, json, readJson, text, intOrNull } from "@/lib/http";
import { creditBalances, redeemCredit } from "@/lib/crm";
import { requireIntentKey, requireStaff, requireWriter } from "@/lib/staff";
import type { CreditBucket } from "@/lib/loyalty-math";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = requireWriter(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Customer not found." }, 404);
  const body = await readJson(request);
  const bucket = text(body.credit_bucket) as CreditBucket;
  const amount = intOrNull(body.amount_cents) ?? 0;
  const key = requireIntentKey(request);
  if (key instanceof Response) return key;
  const result = await redeemCredit({
    storeId: session.store.id,
    customerId: id,
    bucket,
    amountCents: amount,
    idempotencyKey: key,
    actor: session.identity.sub,
    usedBookSubtotalCents: intOrNull(body.eligible_used_book_subtotal_cents) ?? 0,
    squareOrderId: text(body.square_order_id) || null,
  });
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ balances: await creditBalances(session.store.id, id) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
