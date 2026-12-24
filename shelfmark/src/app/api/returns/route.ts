// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, isUuid, json, readJson, text } from "@/lib/http";
import { adjustQuantity, allocateCode, writeLedger, yyyymm } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const vendorId = text(body.vendor_id);
    if (!isUuid(vendorId)) return json({ error: "Choose a vendor." }, 400);
    const vendor = await sqlOne(`select id from vendors where store_id = $1 and id = $2`, [session.store.id, vendorId]);
    if (!vendor) return json({ error: "Choose a vendor." }, 400);
    const qty = Math.max(1, intOrNull(body.qty) ?? 1);
    const returnNumber = await allocateCode(
      session.store.id,
      `return-${yyyymm()}`,
      (n) => `RT-${yyyymm()}-${String(n).padStart(3, "0")}`,
      `select id from vendor_returns where store_id = $1 and return_number = $2`,
    );
    const row = await sqlOne(
      `insert into vendor_returns (store_id, return_number, vendor_id, catalog_item_id, isbn_13, reason, qty, status, expected_credit_cents, notes)
       values ($1,$2,$3,$4,$5,$6,$7,'DRAFT',$8,$9) returning *`,
      [
        session.store.id,
        returnNumber,
        vendorId,
        text(body.catalog_item_id) || null,
        text(body.isbn_13) || null,
        text(body.reason) || "SLOW_SELLER_60_90",
        qty,
        intOrNull(body.expected_credit_cents),
        text(body.notes) || null,
      ],
    );
    return json({ return: row });
  });
}

export async function PATCH(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const id = text(body.id);
    if (!isUuid(id)) return json({ error: "Return not found." }, 404);
    const status = text(body.status);
    const rma = text(body.rma_number);
    const current = await sqlOne<{ catalog_item_id: string | null; qty: number; status: string }>(
      `select catalog_item_id, qty, status from vendor_returns where store_id = $1 and id = $2`,
      [session.store.id, id],
    );
    if (!current) return json({ error: "Return not found." }, 404);
    if (["SHIPPED", "CREDIT_PENDING", "CREDITED"].includes(status) && !rma && current.status !== "SHIPPED") {
      const existing = await sqlOne<{ rma_number: string | null }>(`select rma_number from vendor_returns where store_id = $1 and id = $2`, [session.store.id, id]);
      if (!existing?.rma_number) return json({ error: "Record the RMA number before marking a return shipped." }, 400);
    }
    await sql(
      `update vendor_returns set status = $3, rma_number = coalesce(nullif($4,''), rma_number), updated_at = now()
       where store_id = $1 and id = $2`,
      [session.store.id, id, status, rma],
    );
    if (status === "SHIPPED" && current.status !== "SHIPPED" && current.catalog_item_id) {
      const item = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where store_id = $1 and id = $2`, [
        session.store.id,
        current.catalog_item_id,
      ]);
      if (item) {
        const delta = -Math.min(item.qty_on_hand, current.qty);
        const next = await adjustQuantity(session.store.id, current.catalog_item_id, delta);
        if (next !== null && delta !== 0) {
          await writeLedger({
            storeId: session.store.id,
            itemId: current.catalog_item_id,
            delta,
            after: next,
            reason: "RETURN_TO_VENDOR",
            actor: session.identity.sub,
          });
        }
      }
    }
    return json({ ok: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
