// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import { countSubscribed, setSubscriberStatus, type SubscriberStatus } from "@/lib/newsletter";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const { id } = await context.params;
  return withStaffStore(request, true, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const status = text(body.status).toUpperCase();
    if (status !== "SUBSCRIBED" && status !== "UNSUBSCRIBED") {
      return json({ error: "Choose subscribed or unsubscribed." }, 400);
    }
    try {
      const subscriber = await setSubscriberStatus(session.storeId, id, status as SubscriberStatus);
      return json({ subscriber, subscribed_count: await countSubscribed(session.storeId) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not update that subscriber." }, errorStatus(error, 400));
    }
  });
}
