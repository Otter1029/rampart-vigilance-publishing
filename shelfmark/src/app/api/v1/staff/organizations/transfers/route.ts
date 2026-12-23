// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";
import {
  listTransfers,
  organizationForStore,
  requireManager,
  storesShareOrganization,
} from "@/lib/organizations";
import { requireSameOrigin } from "@/lib/request-guard";
import { requireStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaffStore(request);
  if (session instanceof Response) return session;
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
    `select i.id, i.transfer_id, i.isbn, i.title, i.condition_code, i.qty, i.unit_cost_cents, i.received_qty
       from inter_store_transfer_items i
       join inter_store_transfers t on t.id = i.transfer_id
      where t.organization_id = $1
      order by i.title`,
    [organization.id],
  );
  return json({ transfers, items });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  const session = await requireStaffStore(request, true);
  if (session instanceof Response) return session;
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
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) return json({ error: "Add at least one transfer item." }, 400);
  const transfer = await sqlOne<{ id: string; status: string }>(
    `insert into inter_store_transfers (
       organization_id, from_store_id, to_store_id, status, transfer_ref, notes, created_by
     ) values ($1,$2,$3,'DRAFT',$4,$5,$6)
     returning id, status`,
    [organization.id, fromStoreId, toStoreId, text(body.transfer_ref) || `XFER-${randomUUID().slice(0, 8)}`, text(body.notes) || null, session.userSub],
  );
  if (!transfer) return json({ error: "Could not create the transfer." }, 500);
  for (const raw of items) {
    const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const title = text(item.title);
    const qty = Number(item.qty);
    if (!title || !Number.isInteger(qty) || qty < 1) {
      return json({ error: "Each transfer item needs a title and a quantity of at least 1." }, 400);
    }
    await sql(
      `insert into inter_store_transfer_items (transfer_id, isbn, title, condition_code, qty, unit_cost_cents)
       values ($1,$2,$3,$4,$5,$6)`,
      [transfer.id, text(item.isbn) || null, title, text(item.condition_code) || null, qty, Number.isFinite(Number(item.unit_cost_cents)) ? Math.round(Number(item.unit_cost_cents)) : null],
    );
  }
  return json({ transfer });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
