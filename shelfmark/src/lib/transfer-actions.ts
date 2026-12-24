// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withStaffStore } from "@/lib/staff-store";
import { withTransaction } from "./db";
import { json } from "./http";
import { organizationForStore, requireManager, requireUuid, transferForOrg } from "./organizations";
import { requireSameOrigin } from "./request-guard";

export async function transitionTransfer(request: Request, transferId: string, action: "ship" | "receive" | "cancel"): Promise<Response> {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const badId = requireUuid(transferId, "transfer id");
  if (badId) return badId;
    return withStaffStore(request, true, async (session) => {
    const blocked = requireManager(session);
    if (blocked) return blocked;
    const organization = await organizationForStore(session.storeId);
    if (!organization) return json({ error: "This store is not in a store group." }, 404);
    const transfer = await transferForOrg(organization.id, transferId);
    if (!transfer) return json({ error: "Transfer not found." }, 404);

    const changed = await withTransaction(async (query) => {
      if (action === "cancel") {
        const rows = await query<{ id: string }>(
          `update public.inter_store_transfers
              set status = 'CANCELED'
            where id = $1 and organization_id = $2 and status in ('DRAFT', 'IN_TRANSIT')
            returning id`,
          [transfer.id, organization.id],
        );
        return rows.length;
      }
      if (action === "ship") {
        const rows = await query<{ id: string }>(
          `update public.inter_store_transfers
              set status = 'IN_TRANSIT', shipped_at = now()
            where id = $1 and organization_id = $2 and status = 'DRAFT'
            returning id`,
          [transfer.id, organization.id],
        );
        return rows.length;
      }
      const rows = await query<{ id: string }>(
        `update public.inter_store_transfers
            set status = 'RECEIVED', received_at = now()
          where id = $1 and organization_id = $2 and status = 'IN_TRANSIT'
          returning id`,
        [transfer.id, organization.id],
      );
      if (rows.length === 1) {
        await query(
          `update public.inter_store_transfer_items set received_qty = qty where transfer_id = $1`,
          [transfer.id],
        );
      }
      return rows.length;
    });

    if (changed !== 1) {
      return json({ error: "This transfer is no longer in the expected status." }, 409);
    }
    if (action === "cancel") return json({ ok: true, status: "CANCELED" });
    if (action === "ship") return json({ ok: true, status: "IN_TRANSIT" });
    return json({ ok: true, status: "RECEIVED" });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
