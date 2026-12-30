// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";
import { getSupportTicket, publicTicket, updateSupportTicket } from "@/lib/support-tickets";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    const ticket = await getSupportTicket(session.storeId, id);
    if (!ticket) return json({ error: "That support ticket was not found." }, 404);
    return json({ ticket: publicTicket(ticket, true) });
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const { id } = await context.params;
    const body = await readJson(request);
    try {
      const ticket = await updateSupportTicket({
        storeId: session.storeId,
        id,
        role: session.role,
        confirmFixed: body.confirm_fixed === true,
        status: body.status,
        triageNotes: body.triage_notes,
        supportTeamTag: body.support_team_tag,
      });
      return json({ ticket: publicTicket(ticket, true) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not update that ticket." }, errorStatus(error, 400));
    }
  });
}
