// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { checkoutSale, type CheckoutTender } from "@/lib/checkout";
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireCounterStaff(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const tenders = Array.isArray(body.tenders) ? body.tenders as CheckoutTender[] : [];
  try {
    const result = await checkoutSale({
      storeId: session.storeId,
      actor: session.userSub,
      orderRef: text(body.order_ref) || undefined,
      idempotencyKey: text(body.idempotency_key) || text(request.headers.get("idempotency-key")) || crypto.randomUUID(),
      subtotalCents: Number(body.subtotal_cents),
      taxCents: Number(body.tax_cents ?? 0),
      tenders,
      items: Array.isArray(body.items) ? body.items as Array<{ catalog_item_id?: string; qty?: number }> : [],
      giftCardSale: body.gift_card_sale === true,
    });
    return json({ ...result, sandbox: true, live_charges: false });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Checkout failed." }, errorStatus(error, 400));
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
