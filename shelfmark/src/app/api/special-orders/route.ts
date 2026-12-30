// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { json, readJson } from "@/lib/http";
import { createSpecialOrder, listSpecialOrders } from "@/lib/special-orders";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const url = new URL(request.url);
    const orders = await listSpecialOrders(session.storeId, url.searchParams.get("status") ?? "", url.searchParams.get("q") ?? "");
    return json({ orders });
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
      const order = await createSpecialOrder({
        storeId: session.storeId,
        userSub: session.userSub,
        userName: member?.display_name || "Team member",
        customerName: body.customer_name,
        customerContact: body.customer_contact,
        isbn: body.isbn_13,
        title: body.title,
        author: body.author,
        qty: body.qty,
        orderKind: body.order_kind,
        releaseDate: body.release_date,
        depositCents: body.deposit_cents,
        notes: body.notes,
      });
      return json({ order }, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save that special order." }, errorStatus(error, 400));
    }
  });
}
