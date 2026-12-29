// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withStaffStore } from "@/lib/staff-store";
import { withTransaction } from "./db";
import { json, readJson } from "./http";
import { organizationForStore, requireManager, requireUuid, transferForOrg } from "./organizations";
import { requireSameOrigin } from "./request-guard";
import {
  adjustTransferQty,
  listTransferItems,
  receiveTransferQty,
  transferErrorMessage,
} from "./transfer-stock";

type ReceiveLine = { id?: string; qty?: number };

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

    const body = action === "receive" ? await readJson(request).catch(() => ({})) : {};
    try {
      const result = await withTransaction(async (query) => {
        const locked = await query<{
          id: string;
          from_store_id: string;
          to_store_id: string;
          status: string;
        }>(
          `select id, from_store_id, to_store_id, status
             from inter_store_transfers
            where id = $1 and organization_id = $2
            for update`,
          [transfer.id, organization.id],
        );
        const current = locked[0];
        if (!current) return { error: "Transfer not found.", status: 404 as const };

        if (action === "ship") {
          if (current.status === "IN_TRANSIT" || current.status === "RECEIVED") {
            return { ok: true, status: current.status };
          }
          if (current.status !== "DRAFT") {
            return { error: "This transfer is no longer in the expected status.", status: 409 as const };
          }
          const items = await listTransferItems(query, current.id);
          if (items.length === 0) return { error: "Add at least one transfer item.", status: 400 as const };
          for (const item of items) {
            if (!item.from_catalog_item_id) {
              return { error: "Each transfer item must come from the sending store catalog.", status: 400 as const };
            }
            if (item.shipped_qty > 0) continue;
            await adjustTransferQty(query, {
              storeId: current.from_store_id,
              itemId: item.from_catalog_item_id,
              delta: -item.qty,
              actor: session.userSub,
              transferId: current.id,
              notes: "Transfer ship",
            });
            await query(
              `update inter_store_transfer_items set shipped_qty = qty where id = $1`,
              [item.id],
            );
          }
          await query(
            `update inter_store_transfers
                set status = 'IN_TRANSIT', shipped_at = coalesce(shipped_at, now())
              where id = $1`,
            [current.id],
          );
          return { ok: true, status: "IN_TRANSIT" };
        }

        if (action === "cancel") {
          if (current.status === "CANCELED") return { ok: true, status: "CANCELED" };
          if (current.status === "RECEIVED") {
            return { error: "A fully received transfer cannot be canceled.", status: 409 as const };
          }
          if (current.status !== "DRAFT" && current.status !== "IN_TRANSIT") {
            return { error: "This transfer is no longer in the expected status.", status: 409 as const };
          }
          if (current.status === "IN_TRANSIT") {
            const items = await listTransferItems(query, current.id);
            for (const item of items) {
              const outstanding = Math.max(0, item.shipped_qty - item.received_qty);
              if (outstanding > 0 && item.from_catalog_item_id) {
                await adjustTransferQty(query, {
                  storeId: current.from_store_id,
                  itemId: item.from_catalog_item_id,
                  delta: outstanding,
                  actor: session.userSub,
                  transferId: current.id,
                  notes: "Transfer cancel restore",
                });
              }
            }
          }
          await query(
            `update inter_store_transfers set status = 'CANCELED' where id = $1`,
            [current.id],
          );
          return { ok: true, status: "CANCELED" };
        }

        if (current.status === "RECEIVED") return { ok: true, status: "RECEIVED" };
        if (current.status !== "IN_TRANSIT") {
          return { error: "This transfer is no longer in the expected status.", status: 409 as const };
        }
        const items = await listTransferItems(query, current.id);
        const requested = Array.isArray((body as { items?: ReceiveLine[] }).items)
          ? (body as { items: ReceiveLine[] }).items
          : null;
        for (const item of items) {
          const remaining = item.qty - item.received_qty;
          if (remaining <= 0) continue;
          const line = requested?.find((row) => row.id === item.id);
          const qty = requested ? Math.round(Number(line?.qty ?? 0)) : remaining;
          if (qty <= 0) continue;
          if (qty > remaining) {
            return { error: "Cannot receive more than the remaining transfer quantity.", status: 409 as const };
          }
          await receiveTransferQty(query, {
            transferId: current.id,
            itemId: item.id,
            qty,
            actor: session.userSub,
          });
        }
        const after = await listTransferItems(query, current.id);
        const complete = after.every((item) => item.received_qty >= item.qty);
        if (complete) {
          await query(
            `update inter_store_transfers
                set status = 'RECEIVED', received_at = coalesce(received_at, now())
              where id = $1`,
            [current.id],
          );
          return { ok: true, status: "RECEIVED" };
        }
        return { ok: true, status: "IN_TRANSIT" };
      });

      if ("error" in result) return json({ error: result.error }, Number(result.status));
      return json(result);
    } catch (error) {
      const mapped = transferErrorMessage(error);
      return json({ error: mapped.message }, mapped.status);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
