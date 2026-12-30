// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson } from "@/lib/http";
import { addSubscriber, countSubscribed, listSubscribers, syncOptedInCustomers } from "@/lib/newsletter";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const url = new URL(request.url);
    const subscribers = await listSubscribers(
      session.storeId,
      url.searchParams.get("status") ?? "",
      url.searchParams.get("q") ?? "",
    );
    return json({
      subscribers,
      subscribed_count: await countSubscribed(session.storeId),
    });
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
    try {
      if (body.action === "sync") {
        const manager = requireOwnerManager(session);
        if (manager) return manager;
        const result = await syncOptedInCustomers(session.storeId);
        return json({
          ...result,
          subscribers: await listSubscribers(session.storeId, "ALL", ""),
          subscribed_count: await countSubscribed(session.storeId),
        });
      }
      const result = await addSubscriber({
        storeId: session.storeId,
        email: body.email,
        name: body.name,
        source: "COUNTER",
        allowResubscribe: true,
      });
      return json({
        subscriber: result.subscriber,
        created: result.created,
        subscribed_count: await countSubscribed(session.storeId),
      }, result.created ? 201 : 200);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save that subscriber." }, errorStatus(error, 400));
    }
  });
}
