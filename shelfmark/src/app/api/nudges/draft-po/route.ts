// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { isUuid, json, readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const itemId = text(body.catalog_item_id);
    if (!isUuid(itemId)) return json({ error: "Choose an item for the draft purchase order." }, 400);
    const item = await sqlOne<{ id: string; title: string; isbn_13: string | null; sku: string; default_vendor_id: string | null; retail_price_cents: number | null }>(
      `select id, title, isbn_13, sku, default_vendor_id, retail_price_cents from catalog_items where store_id = $1 and id = $2 and is_sample = false`,
      [session.store.id, itemId],
    );
    if (!item) return json({ error: "That item is not on this store floor." }, 404);
    const vendor = item.default_vendor_id
      ? await sqlOne<{ id: string; distributor_channel: string }>(`select id, distributor_channel from vendors where store_id = $1 and id = $2`, [session.store.id, item.default_vendor_id])
      : await sqlOne<{ id: string; distributor_channel: string }>(`select id, distributor_channel from vendors where store_id = $1 and vendor_code = 'INGRAM'`, [session.store.id]);
    if (!vendor) return json({ error: "Add a vendor before creating a draft purchase order." }, 400);
    let po = await sqlOne<{ id: string }>(
      `select id from purchase_orders where store_id = $1 and status = 'DRAFT' and vendor_id = $2 and is_sample = false order by created_at desc limit 1`,
      [session.store.id, vendor.id],
    );
    if (!po) {
      const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
      po = await sqlOne<{ id: string }>(
        `insert into purchase_orders (store_id, po_number, vendor_id, distributor_channel, status, notes)
         values ($1,$2,$3,$4,'DRAFT','Draft from low-stock nudge') returning id`,
        [session.store.id, `DFT-${day}-${item.sku}`.slice(0, 40), vendor.id, vendor.distributor_channel],
      );
    }
    if (!po) return json({ error: "Could not open a draft purchase order." }, 500);
    const line = await sqlOne<{ n: string }>(`select coalesce(max(line_no),0)::text as n from purchase_order_lines where purchase_order_id = $1`, [po.id]);
    const existing = await sqlOne(
      `select id from purchase_order_lines where store_id = $1 and purchase_order_id = $2 and catalog_item_id = $3`,
      [session.store.id, po.id, item.id],
    );
    if (!existing) {
      await sql(
        `insert into purchase_order_lines (store_id, purchase_order_id, line_no, catalog_item_id, isbn_13, sku, description, qty_ordered, unit_list_cents)
         values ($1,$2,$3,$4,$5,$6,$7,1,$8)`,
        [session.store.id, po.id, Number(line?.n ?? 0) + 1, item.id, item.isbn_13, item.sku, item.title, item.retail_price_cents],
      );
    }
    return json({ purchase_order_id: po.id, status: "DRAFT" });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
