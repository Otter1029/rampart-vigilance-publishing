// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";
import { listStaffPins, staffPinDeviceKey, verifyStaffQuickSwitch } from "@/lib/staff-pins";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const pins = (await listStaffPins(session.storeId)).filter((pin) => pin.active).map((pin) => ({
      user_sub: pin.user_sub,
      display_name: pin.display_name,
      role: pin.role,
      locked: pin.locked,
    }));
    return json({ clerks: pins });
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const userSub = text(body.user_sub);
    const result = await verifyStaffQuickSwitch({
      storeId: session.storeId,
      userSub,
      pin: text(body.pin),
      deviceKey: staffPinDeviceKey(request, session.userSub),
    });
    if (!result.ok) return json({ error: result.error }, result.status);
    return json({
      ok: true,
      clerk: {
        user_sub: result.user_sub,
        display_name: result.display_name,
        role: result.role,
      },
      session_unchanged: true,
    });
  });
}
