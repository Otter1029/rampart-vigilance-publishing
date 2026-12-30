// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { listRecentSales, saleReceiptForStore } from "@/lib/sales";
import { requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const orderRef = new URL(request.url).searchParams.get("order_ref")?.trim() ?? "";
    if (orderRef) {
      const receipt = await saleReceiptForStore(session.storeId, orderRef);
      if (!receipt) return json({ error: "Receipt not found." }, 404);
      return json({ receipt });
    }
    return json({ sales: await listRecentSales(session.storeId) });
  });
}
