// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";
import { clearStaffPinLockout, listStaffPins, saveStaffPin } from "@/lib/staff-pins";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    return json({ pins: await listStaffPins(session.storeId) });
  });
}

export async function PUT(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const targetKeys = ["userSub", "user", "sub", "staff_sub", "staffSub"];
    if (targetKeys.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      return json({ error: "Choose the staff member with user_sub." }, 400);
    }
    const userSub = text(body.user_sub);
    if (!userSub) return json({ error: "Choose a staff member." }, 400);
    try {
      const pin = await saveStaffPin({
        storeId: session.storeId,
        userSub,
        displayName: text(body.display_name) || "Staff",
        role: session.role,
        pin: text(body.pin),
      });
      return json({ pin });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save the staff PIN." }, errorStatus(error, 400));
    }
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    if (["userSub", "user", "sub", "staff_sub", "staffSub"].some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      return json({ error: "Choose the staff member with user_sub." }, 400);
    }
    const userSub = text(body.user_sub);
    if (!userSub) return json({ error: "Choose a staff member." }, 400);
    if (text(body.action) !== "clear_lockout") return json({ error: "Choose an action." }, 400);
    await clearStaffPinLockout(userSub);
    return json({ ok: true });
  });
}
