// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { withCustomer } from "@/lib/customer-auth";
import { allocateCode, yyyymm } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withCustomer(request, async (claims) => {
    const body = await readJson(request);
    const itemId = text(body.catalog_item_id);
    const item = await sqlOne<{ title: string; author: string | null; isbn_13: string | null }>(
      `select title, author, isbn_13 from catalog_items where store_id = $1 and id = $2 and qty_on_hand > 0 and is_sample = false`,
      [claims.store_id, itemId],
    );
    if (!item) return Response.json({ error: "That title is not on the shelf right now." }, { status: 404 });
    const account = await sqlOne<{ email_normalized: string; display_name: string | null }>(
      `select email_normalized, display_name from customer_accounts where store_id = $1 and id = $2`,
      [claims.store_id, claims.sub],
    );
    const requestId = await allocateCode(
      claims.store_id,
      `wish-${yyyymm()}`,
      (n) => `WL-${yyyymm()}-${String(n).padStart(4, "0")}`,
      `select id from customer_wishlists where store_id = $1 and request_id = $2`,
    );
    await sql(
      `insert into customer_wishlists (
         store_id, request_id, request_type, customer_name, email, preferred_contact, title, author, isbn_13, notes
       ) values ($1,$2,'USED_WISH_LIST',$3,$4,'EMAIL',$5,$6,$7,$8)`,
      [claims.store_id, requestId, account?.display_name || "Customer", account?.email_normalized ?? null, item.title, item.author, item.isbn_13, "Hold requested from the customer account."],
    );
    return Response.json({ ok: true, request_id: requestId });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
