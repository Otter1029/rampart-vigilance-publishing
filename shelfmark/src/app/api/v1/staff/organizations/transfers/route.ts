// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { sql, withTransaction } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import { listTransfers, organizationForStore, requireManager, storesShareOrganization } from "@/lib/organizations";
import { requireSameOrigin } from "@/lib/request-guard";
import { withStaffStore } from "@/lib/staff-store";
import { loadSenderCatalogItem } from "@/lib/transfer-stock";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaffStore(request, false, async (session) => {
    const organization = await organizationForStore(session.storeId);
    if (!organization) return json({ transfers: [] });
    const transfers = await listTransfers(organization.id);
    const items = transfers.length === 0 ? [] : await sql<{
      id: string;
      transfer_id: string;
      isbn: string | null;
      title: string;
      condition_code: string | null;
      qty: number;
      unit_cost_cents: number | null;
      received_qty: number;
    }>(
      `select i.id, i.transfer_id, i.isbn, i.title, i.condition_code, i.qty, i.unit_cost_cents, i.received_qty,
              i.from_catalog_item_id, i.to_catalog_item_id, i.retail_price_cents, i.sku, i.shipped_qty
         from inter_store_transfer_items i
         join inter_store_transfers t on t.id = i.transfer_id
        where t.organization_id = $1
        order by i.title`,
      [organization.id],
    );
    return json({ transfers, items });
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
    return withStaffStore(request, true, async (session) => {
    const blocked = requireManager(session);
    if (blocked) return blocked;
    const organization = await organizationForStore(session.storeId);
    if (!organization) return json({ error: "Create a store group before transferring stock." }, 409);
    const body = await readJson(request);
    const fromStoreId = text(body.from_store_id) || session.storeId;
    const toStoreId = text(body.to_store_id);
    if (!isUuid(fromStoreId) || !isUuid(toStoreId)) {
      return json({ error: "Send valid from_store_id and to_store_id values.", code: "INVALID_UUID" }, 400);
    }
    if (fromStoreId === toStoreId) {
      return json({ error: "Choose two different stores for a transfer.", code: "SAME_STORE" }, 400);
    }
    if (!(await storesShareOrganization(organization.id, fromStoreId, toStoreId))) {
      return json({ error: "Both stores must belong to this store group." }, 400);
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) return json({ error: "Add at least one transfer item." }, 400);
    const requested: Array<{ catalog_item_id: string; qty: number }> = [];
    for (const raw of rawItems) {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const catalogItemId = text(item.catalog_item_id);
      const qty = Number(item.qty);
      if (!isUuid(catalogItemId) || !Number.isInteger(qty) || qty < 1) {
        return json({ error: "Each transfer item needs a catalog item from the sending store and a quantity of at least 1." }, 400);
      }
      requested.push({ catalog_item_id: catalogItemId, qty });
    }
    try {
      const transfer = await withTransaction(async (query) => {
        const items = [];
        for (const line of requested) {
          const catalog = await loadSenderCatalogItem(query, fromStoreId, line.catalog_item_id);
          if (!catalog) {
            throw Object.assign(new Error("Pick each item from the sending store catalog."), { status: 400 });
          }
          if (line.qty > catalog.qty_on_hand) {
            throw Object.assign(new Error("That quantity is more than the sending store has on hand."), { status: 409 });
          }
          items.push({ catalog, qty: line.qty });
        }
        const rows = await query<{ id: string; status: string }>(
          `insert into inter_store_transfers (
             organization_id, from_store_id, to_store_id, status, transfer_ref, notes, created_by
           ) values ($1,$2,$3,'DRAFT',$4,$5,$6)
           returning id, status`,
          [organization.id, fromStoreId, toStoreId, text(body.transfer_ref) || `XFER-${randomUUID().slice(0, 8)}`, text(body.notes) || null, session.userSub],
        );
        const created = rows[0];
        if (!created) return null;
        for (const item of items) {
          await query(
            `insert into inter_store_transfer_items (
               transfer_id, isbn, title, condition_code, qty, unit_cost_cents,
               from_catalog_item_id, retail_price_cents, item_type, sku
             ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              created.id,
              item.catalog.isbn_13,
              item.catalog.title,
              item.catalog.condition_grade,
              item.qty,
              item.catalog.cost_cents,
              item.catalog.id,
              item.catalog.retail_price_cents,
              item.catalog.item_type,
              item.catalog.sku,
            ],
          );
        }
        return created;
      });
      if (!transfer) return json({ error: "Could not create the transfer." }, 500);
      return json({ transfer });
    } catch (error) {
      const status = error && typeof error === "object" && "status" in error && typeof (error as { status: unknown }).status === "number"
        ? (error as { status: number }).status
        : 400;
      return json({ error: error instanceof Error ? error.message : "Could not create the transfer." }, status);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
