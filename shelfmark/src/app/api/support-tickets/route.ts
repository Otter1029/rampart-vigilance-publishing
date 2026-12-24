// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { json, readJson } from "@/lib/http";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";
import { createSupportTicket, listSupportTickets, publicTicket } from "@/lib/support-tickets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const url = new URL(request.url);
    const tickets = await listSupportTickets(session.storeId, {
      status: url.searchParams.get("status") ?? "",
      severity: url.searchParams.get("severity") ?? "",
      area: url.searchParams.get("area") ?? "",
    });
    return json({ tickets: tickets.map((ticket) => publicTicket({ ...ticket, attachment_data: null }, false)) });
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
    const member = await sqlOne<{ display_name: string | null }>(
      `select display_name from store_memberships where store_id = $1 and user_sub = $2`,
      [session.storeId, session.userSub],
    );
    try {
      const ticket = await createSupportTicket({
        storeId: session.storeId,
        storeName: session.displayName,
        role: session.role,
        userSub: session.userSub,
        userName: member?.display_name || "Team member",
        title: body.title,
        description: body.description,
        severity: body.severity,
        area: body.area,
        attachmentName: body.attachment_name,
        attachmentMime: body.attachment_mime,
        attachmentData: body.attachment_data,
        contextRoute: body.context_route,
        contextViewport: body.context_viewport,
        contextAppVersion: body.context_app_version,
        contextOfflineQueue: body.context_offline_queue,
      });
      return json({ ticket: publicTicket(ticket, true) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save the support ticket." }, errorStatus(error, 400));
    }
  });
}
