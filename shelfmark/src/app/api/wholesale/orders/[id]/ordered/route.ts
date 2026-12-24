// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { markPurchaseOrderOrdered } from "@/lib/receiving";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const { id } = await context.params;
  return withStaffStore(request, true, async (session) => {
    const staff = requireCounterStaff(session);
    if (staff) return staff;
    const manager = requireOwnerManager(session);
    if (manager) return manager;
    try {
      const order = await markPurchaseOrderOrdered(session.storeId, id);
      return json({ order });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not mark that order." }, errorStatus(error, 400));
    }
  });
}
