// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withStaffStore } from "@/lib/staff-store";
import { createBillingPortal } from "@/lib/stripe-billing";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return withStaffStore(request, true, async (session) => {
    if (session.role !== "OWNER") {
      return Response.json({ error: "Only the store owner can open the billing portal." }, { status: 403 });
    }
    return createBillingPortal(session.storeId);
  });
}
