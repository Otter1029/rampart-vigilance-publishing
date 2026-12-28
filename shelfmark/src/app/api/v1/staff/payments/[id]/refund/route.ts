// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { refundPayment } from "@/lib/checkout";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    if (!isUuid(id)) return json({ error: "Send a valid payment id.", code: "INVALID_UUID" }, 400);
    const body = await readJson(request);
    const idempotencyKey = text(body.idempotency_key);
    if (!idempotencyKey) return json({ error: "Send a refund key so this refund is not repeated." }, 400);
    try {
      const payment = await refundPayment({
        storeId: session.storeId,
        paymentId: id,
        amountCents: Number(body.amount_cents),
        actor: session.userSub,
        idempotencyKey,
      });
      return json({ payment, sandbox: true, live_charges: false });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Refund failed." }, errorStatus(error, 400));
    }
  });
}
