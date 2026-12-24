// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { abebooksCsv, amazonCsv, ebayCsv, ingramCsv, squareCsv, type CatalogExportRow } from "@/lib/exports";
import { exportedCellsAreSafe } from "@/lib/export-validate";
import { csvResponse, isUuid, json } from "@/lib/http";
import { loadSquareConfig } from "@/lib/square";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ kind: string }> }) {
    return withSession(request, async (session) => {
    const { kind } = await context.params;
    const items = await sql<CatalogExportRow>(
      `select sku, title, subtitle, author, isbn_13, isbn_10, upc, item_type, condition_grade, retail_price_cents, cost_cents, qty_on_hand,
              reorder_point, notes, condition_notes, publisher, publication_year, binding, online_eligible, online_channels, online_status,
              online_sku, online_list_price_cents, estimated_online_net_cents, online_net_floor_cents, cover_url, image_urls, buyer_condition_note,
              archived_at::text, track_inventory_in_square, price_variable, square_item_id, square_variation_id, is_sample
       from catalog_items where store_id = $1 and archived_at is null`,
      [session.store.id],
    );
    const square = await loadSquareConfig(session.store.id);
    const safeCsv = (filename: string, body: string, contentType?: string) => {
      if (!exportedCellsAreSafe(body)) return json({ error: "Export blocked because a cell failed formula-injection checks." }, 500);
      return csvResponse(filename, body, contentType);
    };
    if (kind === "square") {
      return safeCsv(
        "square-item-library.csv",
        squareCsv(square.locationName, items, session.store.square_tax_name, session.store.tax_rate_bps),
      );
    }
    if (kind === "amazon") return safeCsv("amazon-listings.tsv", amazonCsv(items), "text/tab-separated-values; charset=utf-8");
    if (kind === "ebay") return safeCsv("ebay-listings.csv", ebayCsv(items, "Ingram, TX"));
    if (kind === "abebooks") return safeCsv("abebooks-listings.tsv", abebooksCsv(items), "text/tab-separated-values; charset=utf-8");
    if (kind === "ingram") {
      const poId = new URL(request.url).searchParams.get("po") ?? "";
      if (!poId) return json({ error: "Choose a purchase order to export." }, 400);
      if (!isUuid(poId)) return json({ error: "Purchase order not found." }, 404);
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
        `select l.isbn_13, l.qty_ordered, l.discount_code, l.backorder_action, l.returnable_flag,
                coalesce(l.unit_list_cents, c.retail_price_cents) as unit_list_cents,
                coalesce(l.est_wholesale_cents, c.cost_cents) as est_wholesale_cents,
                coalesce(so.order_number, w.request_id) as request_id
           from purchase_order_lines l
           left join customer_wishlists w on w.store_id = l.store_id and w.id = l.wishlist_id
           left join lateral (
             select order_number
               from special_orders
              where store_id = l.store_id
                and po_id = l.purchase_order_id
                and (
                  isbn_13 = l.isbn_13
                  or (
                    l.catalog_item_id is not null
                    and isbn_13 = (
                      select isbn_13 from catalog_items
                       where store_id = l.store_id and id = l.catalog_item_id
                    )
                  )
                )
              order by created_at
              limit 1
           ) so on true
           left join lateral (
             select retail_price_cents, cost_cents
               from catalog_items
              where store_id = l.store_id
                and archived_at is null
                and (
                  id = l.catalog_item_id
                  or isbn_13 = l.isbn_13
                )
              order by case when id = l.catalog_item_id then 0 else 1 end, updated_at desc
              limit 1
           ) c on true
          where l.store_id = $1 and l.purchase_order_id = $2
          order by l.line_no`,
        [session.store.id, poId],
      );
      const csv = ingramCsv(po.po_number, po.ship_to_account || "VERIFY IN PORTAL", po.distributor_channel, lines);
      return safeCsv(`${po.po_number}-ingram.csv`, csv);
    }
    return json({ error: "Unknown export." }, 404);
  });
}
