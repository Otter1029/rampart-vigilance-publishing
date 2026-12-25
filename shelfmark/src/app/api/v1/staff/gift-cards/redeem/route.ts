// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { publicGiftCardView, redeemGiftCard } from "@/lib/gift-cards";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

function publicRedeemError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Could not redeem the gift card.";
  if (/23505|duplicate key|gift_card_ledger|idempotency_key|constraint/i.test(message)) {
    return "Could not redeem the gift card.";
  }
  return message;
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    try {
      const result = await redeemGiftCard({
        storeId: session.storeId,
        code: text(body.code),
        amountCents: Number(body.amount_cents ?? body.redeem_cents),
        actor: session.userSub,
        idempotencyKey: text(body.idempotency_key) || crypto.randomUUID(),
      });
      return json({ gift_card: publicGiftCardView(result.card), replayed: result.replayed });
    } catch (error) {
      return json({ error: publicRedeemError(error) }, errorStatus(error, 400));
    }
  });
}
