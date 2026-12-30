// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { canApprove } from "@/lib/auth";
import { withStaffStore } from "@/lib/staff-store";
import { loadBillingStatus } from "@/lib/stripe-billing";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    if (!canApprove(session.role)) {
      return Response.json({ error: "Only the store owner or a manager can view billing status." }, { status: 403 });
    }
    return Response.json(await loadBillingStatus(session.storeId));
  });
}
