// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import {
  addSpecialOrderToWholesale,
  notifySpecialOrder,
  updateSpecialOrderStatus,
  type SpecialOrderStatus,
} from "@/lib/special-orders";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const { id } = await context.params;
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const action = text(body.action);
    try {
      if (action === "add_to_wholesale") return json({ order: await addSpecialOrderToWholesale(session.storeId, id) });
      if (action === "mark_arrived") return json({ order: await updateSpecialOrderStatus(session.storeId, id, "ARRIVED") });
      if (action === "notify") return json(await notifySpecialOrder(session.storeId, id));
      if (action === "picked_up") return json({ order: await updateSpecialOrderStatus(session.storeId, id, "PICKED_UP") });
      if (action === "cancel") return json({ order: await updateSpecialOrderStatus(session.storeId, id, "CANCELLED") });
      const status = text(body.status).toUpperCase() as SpecialOrderStatus;
      if (status) return json({ order: await updateSpecialOrderStatus(session.storeId, id, status) });
      return json({ error: "Choose what to do with this order." }, 400);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not update that order." }, errorStatus(error, 400));
    }
  });
}
