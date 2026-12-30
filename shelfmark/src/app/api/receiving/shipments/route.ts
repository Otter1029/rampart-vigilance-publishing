// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { receiveShipment } from "@/lib/receiving";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const orders = await sql(
      `select p.id, p.po_number, p.status, v.vendor_name
         from purchase_orders p
         join vendors v on v.store_id = p.store_id and v.id = p.vendor_id
        where p.store_id = $1 and p.is_sample = false
          and p.status not in ('RECEIVED', 'CANCELLED')
        order by p.created_at desc
        limit 50`,
      [session.storeId],
    );
    const lines = await sql(
      `select purchase_order_id, isbn_13, description, qty_ordered, qty_received
         from purchase_order_lines where store_id = $1`,
      [session.storeId],
    );
    return json({ orders, lines });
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
      const result = await receiveShipment({
        storeId: session.storeId,
        userSub: session.userSub,
        userName: member?.display_name || "Team member",
        poId: text(body.po_id) || null,
        cartonNumber: text(body.carton_number) || null,
        vendorName: text(body.vendor_name) || null,
        lines: body.lines,
        packingList: body.packing_list,
      });
      return json(result, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not receive that box." }, errorStatus(error, 400));
    }
  });
}
