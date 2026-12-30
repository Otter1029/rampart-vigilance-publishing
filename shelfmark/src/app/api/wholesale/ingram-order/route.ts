// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { csvResponse, isUuid, json } from "@/lib/http";
import { exportIngramOrderFile } from "@/lib/receiving";
import { errorStatus, requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const staff = requireCounterStaff(session);
    if (staff) return staff;
    const manager = requireOwnerManager(session);
    if (manager) return json({ error: "Only an owner or manager can download the wholesale order file." }, 403);
    const poId = new URL(request.url).searchParams.get("po") ?? "";
    if (!isUuid(poId)) return json({ error: "Choose a purchase order to export." }, 400);
    try {
      const file = await exportIngramOrderFile(session.storeId, poId);
      return csvResponse(`${file.po.po_number}-ingram-order.csv`, file.csv);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not build the order file." }, errorStatus(error, 400));
    }
  });
}
