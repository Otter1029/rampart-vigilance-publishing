// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { abebooksCsv, amazonCsv, ebayCsv, squareCsv, storeExportLocation, type CatalogExportRow } from "@/lib/exports";
import { exportedCellsAreSafe, validateExportRows, type ExportKind } from "@/lib/export-validate";
import { csvResponse, json } from "@/lib/http";
import { loadSquareConfig } from "@/lib/square";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const KINDS = new Set(["square", "amazon", "ebay", "abebooks"]);

async function loadItems(storeId: string): Promise<CatalogExportRow[]> {
  return sql<CatalogExportRow>(
    `select sku, title, subtitle, author, isbn_13, isbn_10, upc, item_type, condition_grade, retail_price_cents, cost_cents, qty_on_hand,
            reorder_point, notes, condition_notes, publisher, publication_year, binding, online_eligible, online_channels, online_status,
            online_sku, online_list_price_cents, estimated_online_net_cents, online_net_floor_cents, cover_url, image_urls,
            buyer_condition_note, archived_at::text, track_inventory_in_square, price_variable, square_item_id, square_variation_id, is_sample
     from catalog_items where store_id = $1 and archived_at is null`,
    [storeId],
  );
}

export async function GET(request: Request, context: { params: Promise<{ kind: string }> }) {
    return withStaffStore(request, false, async (session) => {
    const { kind } = await context.params;
    if (!KINDS.has(kind)) return json({ error: "Unknown export." }, 404);
    const items = await loadItems(session.storeId);
    const report = validateExportRows(kind as ExportKind, items);
    const preview = new URL(request.url).searchParams.get("preview") === "1";
    if (preview) {
      return json({ kind, ...report, formula_safe: true });
    }

    const square = await loadSquareConfig(session.storeId);
    let body = "";
    let filename = `${kind}-listings.csv`;
    let contentType = "text/csv; charset=utf-8";
    if (kind === "square") {
      const store = await sqlOne<{ square_tax_name: string; tax_rate_bps: number }>(
        `select square_tax_name, tax_rate_bps from stores where id = $1`,
        [session.storeId],
      );
      body = squareCsv(square.locationName, items, store?.square_tax_name || "Sales Tax", store?.tax_rate_bps ?? 825);
      filename = "square-item-library.csv";
    } else if (kind === "amazon") {
      body = amazonCsv(items);
      filename = "amazon-listings.tsv";
      contentType = "text/tab-separated-values; charset=utf-8";
    } else if (kind === "ebay") {
      const place = await sqlOne<{ city: string | null; region: string | null; address: string }>(
        `select city, region, address from stores where id = $1`,
        [session.storeId],
      );
      body = ebayCsv(items, storeExportLocation(place ?? { address: session.address }));
      filename = "ebay-listings.csv";
    } else {
      body = abebooksCsv(items);
      filename = "abebooks-listings.tsv";
      contentType = "text/tab-separated-values; charset=utf-8";
    }
    if (!exportedCellsAreSafe(body)) {
      return json({ error: "Export blocked because a cell failed formula-injection checks." }, 500);
    }
    return csvResponse(filename, body, contentType);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
