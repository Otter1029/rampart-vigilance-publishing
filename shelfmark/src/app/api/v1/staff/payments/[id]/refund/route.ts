// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { refundPayment } from "@/lib/checkout";
import { isUuid, json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireCounterStaff(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Send a valid payment id.", code: "INVALID_UUID" }, 400);
  const body = await readJson(request);
  try {
    const payment = await refundPayment({
      storeId: session.storeId,
      paymentId: id,
      amountCents: Number(body.amount_cents),
      actor: session.userSub,
      idempotencyKey: text(body.idempotency_key) || crypto.randomUUID(),
    });
    return json({ payment, sandbox: true, live_charges: false });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Refund failed." }, errorStatus(error, 400));
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
