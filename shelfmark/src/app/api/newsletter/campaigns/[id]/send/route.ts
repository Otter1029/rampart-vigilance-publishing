// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { json } from "@/lib/http";
import { sendCampaign } from "@/lib/newsletter";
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
    const member = await sqlOne<{ display_name: string | null }>(
      `select display_name from store_memberships where store_id = $1 and user_sub = $2`,
      [session.storeId, session.userSub],
    );
    try {
      const campaign = await sendCampaign({
        storeId: session.storeId,
        campaignId: id,
        userSub: session.userSub,
        userName: member?.display_name || "Team member",
        origin: new URL(request.url).origin,
      });
      return json({ campaign });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not send that newsletter." }, errorStatus(error, 400));
    }
  });
}
