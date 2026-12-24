// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { csvResponse, json } from "@/lib/http";
import { exportSubscribedCsv } from "@/lib/newsletter";
import { requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const staff = requireCounterStaff(session);
    if (staff) return staff;
    const manager = requireOwnerManager(session);
    if (manager) return json({ error: "Only an owner or manager can export the subscriber list." }, 403);
    const csv = await exportSubscribedCsv(session.storeId);
    return csvResponse("newsletter-subscribed.csv", csv);
  });
}
