// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { abebooksCsv, amazonCsv, ebayCsv, ingramCsv, squareCsv, type CatalogExportRow } from "@/lib/exports";
import { csvResponse, json } from "@/lib/http";
import { loadSquareConfig } from "@/lib/square";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ kind: string }> }) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const { kind } = await context.params;
  const items = await sql<CatalogExportRow>(
    `select sku, title, author, isbn_13, upc, item_type, condition_grade, retail_price_cents, cost_cents, qty_on_hand,
            reorder_point, notes, condition_notes, publisher, publication_year, binding, online_eligible, archived_at::text,
            track_inventory_in_square, price_variable, square_item_id
     from catalog_items where store_id = $1 and archived_at is null`,
    [session.store.id],
  );
  const square = await loadSquareConfig(session.store.id);
  if (kind === "square") return csvResponse("square-item-library.csv", squareCsv(square.locationName, items));
  if (kind === "amazon") return csvResponse("amazon-listings.csv", amazonCsv(items));
  if (kind === "ebay") return csvResponse("ebay-listings.csv", ebayCsv(items));
  if (kind === "abebooks") return csvResponse("abebooks-listings.csv", abebooksCsv(items));
  if (kind === "ingram") {
    const poId = new URL(request.url).searchParams.get("po");
    if (!poId) return json({ error: "Choose a purchase order to export." }, 400);
    const po = await sqlOne<{ po_number: string; ship_to_account: string | null; distributor_channel: string }>(
      `select po_number, ship_to_account, distributor_channel from purchase_orders where store_id = $1 and id = $2`,
      [session.store.id, poId],
    );
    if (!po) return json({ error: "Purchase order not found." }, 404);
    const lines = await sql<{
      isbn_13: string | null;
      qty_ordered: number;
      discount_code: string | null;
      backorder_action: string;
      returnable_flag: boolean;
      unit_list_cents: number | null;
      est_wholesale_cents: number | null;
      request_id: string | null;
    }>(
      `select l.isbn_13, l.qty_ordered, l.discount_code, l.backorder_action, l.returnable_flag, l.unit_list_cents, l.est_wholesale_cents, w.request_id
       from purchase_order_lines l
       left join customer_wishlists w on w.store_id = l.store_id and w.id = l.wishlist_id
       where l.store_id = $1 and l.purchase_order_id = $2
       order by l.line_no`,
      [session.store.id, poId],
    );
    return csvResponse(`${po.po_number}-ingram.csv`, ingramCsv(po.po_number, po.ship_to_account || "VERIFY IN PORTAL", po.distributor_channel, lines));
  }
  return json({ error: "Unknown export." }, 404);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
