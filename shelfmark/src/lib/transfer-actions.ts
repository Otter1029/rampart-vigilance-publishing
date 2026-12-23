// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "./db";
import { json } from "./http";
import { organizationForStore, requireManager, requireUuid, transferForOrg, type TransferStatus } from "./organizations";
import { requireSameOrigin } from "./request-guard";
import { requireStaffStore } from "./staff-store";

const NEXT: Record<string, { from: TransferStatus; to: TransferStatus; stamp: "shipped_at" | "received_at" | null }> = {
  ship: { from: "DRAFT", to: "IN_TRANSIT", stamp: "shipped_at" },
  receive: { from: "IN_TRANSIT", to: "RECEIVED", stamp: "received_at" },
  cancel: { from: "DRAFT", to: "CANCELED", stamp: null },
};

export async function transitionTransfer(request: Request, transferId: string, action: "ship" | "receive" | "cancel"): Promise<Response> {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const badId = requireUuid(transferId, "transfer id");
  if (badId) return badId;
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
  const blocked = requireManager(session);
  if (blocked) return blocked;
  const organization = await organizationForStore(session.storeId);
  if (!organization) return json({ error: "This store is not in a store group." }, 404);
  const transfer = await transferForOrg(organization.id, transferId);
  if (!transfer) return json({ error: "Transfer not found." }, 404);

  if (action === "cancel") {
    if (transfer.status !== "DRAFT" && transfer.status !== "IN_TRANSIT") {
      return json({ error: "Only a draft or in-transit transfer can be canceled." }, 409);
    }
    await sql(
      `update inter_store_transfers set status = 'CANCELED' where id = $1 and organization_id = $2`,
      [transfer.id, organization.id],
    );
    return json({ ok: true, status: "CANCELED" });
  }

  const step = NEXT[action];
  if (transfer.status !== step.from) {
    return json({ error: `This transfer must be ${step.from} before it can move to ${step.to}.` }, 409);
  }
  if (step.stamp === "shipped_at") {
    await sql(
      `update inter_store_transfers set status = 'IN_TRANSIT', shipped_at = now() where id = $1 and organization_id = $2`,
      [transfer.id, organization.id],
    );
  } else {
    await sql(
      `update inter_store_transfers set status = 'RECEIVED', received_at = now() where id = $1 and organization_id = $2`,
      [transfer.id, organization.id],
    );
    await sql(
      `update inter_store_transfer_items set received_qty = qty where transfer_id = $1`,
      [transfer.id],
    );
  }
  return json({ ok: true, status: step.to });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
