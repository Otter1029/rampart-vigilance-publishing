// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { activeCloverDevice } from "@/lib/clover-devices";
import { json } from "@/lib/http";
import { requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const device = await activeCloverDevice(session.storeId);
    return json({
      active: Boolean(device),
      device_label: device?.device_label ?? null,
      sandbox: true,
      live_charges: false,
    });
  });
}
