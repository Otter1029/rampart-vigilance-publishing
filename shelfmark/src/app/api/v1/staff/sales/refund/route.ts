// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { refundSale } from "@/lib/sales";
import { errorStatus, requireOwnerOrManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerOrManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const orderRef = text(body.order_ref);
    if (!orderRef) return json({ error: "Choose a sale to refund." }, 400);
    const idempotencyKey = text(body.idempotency_key);
    if (!idempotencyKey) return json({ error: "Send an idempotency key." }, 400);
    try {
      const result = await refundSale({
        storeId: session.storeId,
        orderRef,
        actor: session.userSub,
        restock: body.restock === true,
        idempotencyKey,
      });
      return json({ ok: true, restocked: result.restocked, receipt: result.receipt });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Refund failed." }, errorStatus(error, 400));
    }
  });
}
