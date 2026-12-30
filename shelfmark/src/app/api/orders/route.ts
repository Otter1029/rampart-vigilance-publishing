// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, withSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, isUuid, json, readJson, text } from "@/lib/http";
import { adjustQuantity, allocateCode, flagWishlistMatches, matchWishlists, writeLedger } from "@/lib/inventory";
import { isValidIsbn13, normalizeScan } from "@/lib/isbn";
import { lookupIsbn, safeCoverUrl } from "@/lib/lookup";
import { loadSquareConfig } from "@/lib/square";

export const dynamic = "force-dynamic";

const PREFIX: Record<string, string> = {
  INGRAM_IPAGE: "ING",
  BOOKAZINE: "BZ",
  PUBLISHER_DIRECT: "PUB",
  COFFEE_VENDOR: "COF",
  CONVENIENCE_VENDOR: "CNV",
  OTHER: "OTH",
};

export async function GET(request: Request) {
    return withSession(request, async (session) => {
    const orders = await sql(
      `select p.*, v.vendor_name, v.vendor_code
       from purchase_orders p join vendors v on v.store_id = p.store_id and v.id = p.vendor_id
       where p.store_id = $1 order by p.created_at desc`,
      [session.store.id],
    );
    const lines = await sql(`select * from purchase_order_lines where store_id = $1 order by line_no`, [session.store.id]);
    const vendors = await sql(`select id, vendor_code, vendor_name, distributor_channel from vendors where store_id = $1 and is_active order by vendor_name`, [
      session.store.id,
    ]);
    const returns = await sql(
      `select r.*, v.vendor_name from vendor_returns r join vendors v on v.store_id = r.store_id and v.id = r.vendor_id
       where r.store_id = $1 order by r.created_at desc`,
      [session.store.id],
    );
    return json({ orders, lines, vendors, returns });
  });
}

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const action = text(body.action) || "create";

    if (action === "create") {
      const vendorId = text(body.vendor_id);
      if (!isUuid(vendorId)) return json({ error: "Choose a vendor for this store." }, 400);
      const vendor = await sqlOne<{ id: string; distributor_channel: string }>(
        `select id, distributor_channel from vendors where store_id = $1 and id = $2`,
        [session.store.id, vendorId],
      );
      if (!vendor) return json({ error: "Choose a vendor for this store." }, 400);
      const channel = text(body.distributor_channel) || vendor.distributor_channel;
      const prefix = PREFIX[channel] ?? "OTH";
      const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
      const poNumber = await allocateCode(
        session.store.id,
        `po-${prefix}-${day}`,
        (n) => (n === 1 ? `${prefix}-${day}` : `${prefix}-${day}-${String(n).padStart(2, "0")}`),
        `select id from purchase_orders where store_id = $1 and po_number = $2`,
      );
      const order = await sqlOne(
        `insert into purchase_orders (store_id, po_number, vendor_id, distributor_channel, status, ship_to_account, order_date, notes)
         values ($1,$2,$3,$4,'DRAFT',$5,current_date,$6) returning *`,
        [session.store.id, poNumber, vendor.id, channel, text(body.ship_to_account) || null, text(body.notes) || null],
      );
      return json({ order });
    }

    if (action === "add-line") {
      const poId = text(body.purchase_order_id);
      if (!isUuid(poId)) return json({ error: "Purchase order not found." }, 404);
      const po = await sqlOne<{ id: string; status: string }>(`select id, status from purchase_orders where store_id = $1 and id = $2`, [session.store.id, poId]);
      if (!po) return json({ error: "Purchase order not found." }, 404);
      const count = await sqlOne<{ n: string }>(`select count(*)::text as n from purchase_order_lines where store_id = $1 and purchase_order_id = $2`, [session.store.id, poId]);
      const rawIsbn = text(body.isbn_13);
      const scanned = rawIsbn ? normalizeScan(rawIsbn) : null;
      if (scanned?.checkDigitFailed) return json({ error: "ISBN check digit failed." }, 400);
      const isbn = scanned?.isbn13 || (rawIsbn && isValidIsbn13(rawIsbn) ? rawIsbn : "");
      if (rawIsbn && scanned?.isbn13 === null && scanned?.kind !== "sku" && scanned?.kind !== "upc") {
        return json({ error: "ISBN-13 is not valid." }, 400);
      }
      const wishlistId = text(body.wishlist_id);
      if (wishlistId) {
        if (!isUuid(wishlistId)) return json({ error: "Customer request not found." }, 404);
        const wish = await sqlOne(`select id from customer_wishlists where store_id = $1 and id = $2`, [session.store.id, wishlistId]);
        if (!wish) return json({ error: "Customer request not found." }, 404);
      }
      const qty = Math.max(1, intOrNull(body.qty_ordered) ?? 1);
      let description = text(body.description) || isbn || "Item";
      let lookedUpList: number | null = null;
      if (isbn && (description === isbn || description === "Item" || intOrNull(body.unit_list_cents) === null)) {
        const square = await loadSquareConfig(session.store.id);
        const meta = await lookupIsbn(isbn, square.googleBooksKey);
        if (meta?.title && (description === isbn || description === "Item")) description = meta.title;
        lookedUpList = meta?.list_price_cents ?? null;
      }
      const catalogPrice = isbn
        ? await sqlOne<{ retail_price_cents: number | null }>(
            `select retail_price_cents from catalog_items where store_id = $1 and isbn_13 = $2 and archived_at is null order by updated_at desc limit 1`,
            [session.store.id, isbn],
          )
        : null;
      const list = intOrNull(body.unit_list_cents) ?? catalogPrice?.retail_price_cents ?? lookedUpList;
      const discount = intOrNull(body.discount_pct) ?? 40;
      const wholesale = list === null ? null : Math.round(list * (1 - discount / 100));
      const line = await sqlOne(
        `insert into purchase_order_lines (
          store_id, purchase_order_id, line_no, isbn_13, sku, upc, description, qty_ordered, unit_list_cents, discount_code, discount_pct, est_wholesale_cents, returnable_flag, wishlist_id
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
        [
          session.store.id,
          poId,
          Number(count?.n ?? 0) + 1,
          isbn || null,
          text(body.sku) || null,
          text(body.upc) || null,
          description,
          qty,
          list,
          text(body.discount_code) || "REG",
          discount,
          wholesale,
          body.returnable_flag !== false,
          wishlistId || null,
        ],
      );
      await sql(
        `update purchase_orders set est_total_cents = (
           select coalesce(sum(qty_ordered * coalesce(est_wholesale_cents, unit_list_cents, 0)),0) from purchase_order_lines where purchase_order_id = $2
         ), updated_at = now() where store_id = $1 and id = $2`,
        [session.store.id, poId],
      );
      return json({ line });
    }

    if (action === "approve") {
      if (!canApprove(session.role)) return json({ error: "Only an owner or manager can approve a purchase order." }, 403);
      const poId = text(body.purchase_order_id);
      if (!isUuid(poId)) return json({ error: "Purchase order not found." }, 404);
      await sql(
        `update purchase_orders set status = 'APPROVED', approved_by = $3, approved_at = now(), updated_at = now()
         where store_id = $1 and id = $2 and status in ('DRAFT','PENDING_APPROVAL')`,
        [session.store.id, poId, session.identity.sub],
      );
      return json({ ok: true });
    }

    if (action === "submit") {
      const poId = text(body.purchase_order_id);
      if (!isUuid(poId)) return json({ error: "Purchase order not found." }, 404);
      const po = await sqlOne<{ approved_by: string | null }>(`select approved_by from purchase_orders where store_id = $1 and id = $2`, [session.store.id, poId]);
      if (!po?.approved_by) return json({ error: "Approve the purchase order before marking it submitted." }, 400);
      await sql(`update purchase_orders set status = 'SUBMITTED', updated_at = now() where store_id = $1 and id = $2`, [session.store.id, poId]);
      return json({ ok: true });
    }

    if (action === "receive") {
      const code = text(body.code);
      const scan = normalizeScan(code);
      if (scan.checkDigitFailed) return json({ error: "ISBN check digit failed. Check the barcode and scan again." }, 400);
      const poId = text(body.purchase_order_id);
      if (!isUuid(poId)) return json({ error: "Purchase order not found." }, 404);
      const po = await sqlOne(`select id from purchase_orders where store_id = $1 and id = $2`, [session.store.id, poId]);
      if (!po) return json({ error: "Purchase order not found." }, 404);
      const line = await sqlOne<{
        id: string;
        isbn_13: string | null;
        sku: string | null;
        upc: string | null;
        description: string;
        qty_ordered: number;
        qty_received: number;
        est_wholesale_cents: number | null;
        unit_list_cents: number | null;
      }>(
        `select * from purchase_order_lines
         where store_id = $1 and purchase_order_id = $2
           and (isbn_13 = $3 or sku = $4 or upc = $5)
         order by line_no limit 1`,
        [session.store.id, poId, scan.isbn13, scan.lookup, scan.upc],
      );
      if (!line) return json({ error: "That scan is not on this purchase order." }, 404);
      const qty = Math.max(1, intOrNull(body.qty) ?? 1);
      const sellable = Math.max(0, intOrNull(body.qty_sellable) ?? qty);
      if (line.qty_received + sellable > line.qty_ordered) {
        return json({ error: `Cannot receive more than the ${line.qty_ordered} ordered on this line.` }, 400);
      }
      await sql(`update purchase_order_lines set qty_received = qty_received + $3, updated_at = now() where store_id = $1 and id = $2`, [
        session.store.id,
        line.id,
        sellable,
      ]);

      let item = await sqlOne<{ id: string; qty_on_hand: number }>(
        `select id, qty_on_hand from catalog_items
         where store_id = $1 and archived_at is null and item_type <> 'book_used'
           and (sku = $2 or isbn_13 = $3 or upc = $4)
         limit 1`,
        [session.store.id, line.sku || line.isbn_13 || scan.lookup, line.isbn_13 || scan.isbn13, line.upc || scan.upc],
      );
      if (!item) {
        let title = line.description;
        let author: string | null = null;
        let publisher: string | null = null;
        let year: number | null = null;
        let cover: string | null = null;
        let source = "manual";
        if (scan.isbn13) {
          const square = await loadSquareConfig(session.store.id);
          const meta = await lookupIsbn(scan.isbn13, square.googleBooksKey);
          if (meta) {
            title = meta.title;
            author = meta.author;
            publisher = meta.publisher;
            year = meta.publication_year;
            cover = safeCoverUrl(meta.cover_url);
            source = meta.metadata_source;
          }
        }
        item = await sqlOne<{ id: string; qty_on_hand: number }>(
          `insert into catalog_items (
            store_id, item_type, sku, isbn_13, upc, title, author, publisher, publication_year, cover_url,
            condition_grade, cost_cents, retail_price_cents, qty_on_hand, metadata_source, shelf_section
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'NEW',$11,$12,$13,$14,'NEW-RECEIVING')
          returning id, qty_on_hand`,
          [
            session.store.id,
            scan.isbn13 ? "book_new" : "convenience_packaged",
            line.sku || scan.isbn13 || scan.upc || scan.lookup,
            scan.isbn13,
            scan.upc,
            title,
            author,
            publisher,
            year,
            cover,
            line.est_wholesale_cents,
            line.unit_list_cents,
            sellable,
            source,
          ],
        );
      } else if (sellable > 0) {
        const next = await adjustQuantity(session.store.id, item.id, sellable);
        if (next === null) return json({ error: "Could not update on-hand quantity." }, 400);
        item = { id: item.id, qty_on_hand: next };
      }
      if (item && sellable > 0) {
        await writeLedger({
          storeId: session.store.id,
          itemId: item.id,
          delta: sellable,
          after: item.qty_on_hand,
          reason: "PO_RECEIPT",
          actor: session.identity.sub,
          refTable: "purchase_order_lines",
          refId: line.id,
        });
        const matches = await matchWishlists(session.store.id, line.isbn_13 || scan.isbn13, line.description);
        if (matches.length) await flagWishlistMatches(session.store.id, item.id, matches as Array<{ id: string }>);
      }
      await sql(
        `insert into receiving_events (store_id, purchase_order_line_id, catalog_item_id, scanned_code, qty_received, qty_sellable, qty_rejected, issue, invoice_number)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [session.store.id, line.id, item?.id ?? null, scan.lookup, qty, sellable, Math.max(0, qty - sellable), text(body.issue) || "none", text(body.invoice_number) || null],
      );
      const remaining = await sqlOne<{ open: string }>(
        `select count(*)::text as open from purchase_order_lines where store_id = $1 and purchase_order_id = $2 and qty_received < qty_ordered`,
        [session.store.id, poId],
      );
      await sql(`update purchase_orders set status = $3, updated_at = now() where store_id = $1 and id = $2`, [
        session.store.id,
        poId,
        Number(remaining?.open ?? 0) === 0 ? "RECEIVED" : "PARTIALLY_RECEIVED",
      ]);
      const matches = await matchWishlists(session.store.id, line.isbn_13 || scan.isbn13, line.description);
      return json({ ok: true, item, wishlists: matches, line });
    }

    if (action === "backorder") {
      const lineId = text(body.line_id);
      if (!isUuid(lineId)) return json({ error: "Purchase order line not found." }, 404);
      await sql(
        `update purchase_order_lines set backorder_since = current_date, backorder_action = $3, updated_at = now()
         where store_id = $1 and id = $2`,
        [session.store.id, lineId, text(body.backorder_action) || "HOLD"],
      );
      await sql(
        `update purchase_orders set status = 'BACKORDER_OPEN', updated_at = now()
         where store_id = $1 and id = (select purchase_order_id from purchase_order_lines where id = $2 and store_id = $1)`,
        [session.store.id, lineId],
      );
      return json({ ok: true });
    }

    return json({ error: "Unknown order action." }, 400);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
