// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction } from "./db";
import { adjustQuantity, writeLedger } from "./inventory";
import { isValidIsbn13, normalizeScan } from "./isbn";
import { toCsv } from "./money";
import { loadWholesaleSettings } from "./partner-links";
import { markMatchingSpecialOrdersArrived } from "./special-orders";

export type ReceiveLineInput = { isbn_13?: string; isbn?: string; qty?: number; title?: string };

export type ExpectedLine = {
  isbn_13: string;
  title: string;
  expected_qty: number;
  received_qty: number;
  shortage: number;
  overage: number;
};

export function parsePackingList(text: string): Array<{ isbn_13: string; qty: number; title: string }> {
  const rows: Array<{ isbn_13: string; qty: number; title: string }> = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[,\t]/).map((part) => part.trim().replace(/^"|"$/g, ""));
    if (/^isbn/i.test(parts[0] || "")) continue;
    const scan = normalizeScan(parts[0] || "");
    if (!scan.isbn13 || !isValidIsbn13(scan.isbn13)) continue;
    const qty = Math.max(1, Math.round(Number(parts[1] || "1") || 1));
    rows.push({ isbn_13: scan.isbn13, qty, title: parts[2] || scan.isbn13 });
  }
  return rows;
}

export function summarizeExpectedReceived(
  expected: Array<{ isbn_13: string | null; title: string; qty: number }>,
  received: Array<{ isbn_13: string; qty: number; title?: string }>,
): { lines: ExpectedLine[]; total_expected: number; total_received: number; shortage_count: number; overage_count: number } {
  const map = new Map<string, ExpectedLine>();
  for (const row of expected) {
    const isbn = row.isbn_13 || "";
    if (!isbn) continue;
    const current = map.get(isbn) ?? { isbn_13: isbn, title: row.title, expected_qty: 0, received_qty: 0, shortage: 0, overage: 0 };
    current.expected_qty += row.qty;
    map.set(isbn, current);
  }
  for (const row of received) {
    const current = map.get(row.isbn_13) ?? {
      isbn_13: row.isbn_13,
      title: row.title || row.isbn_13,
      expected_qty: 0,
      received_qty: 0,
      shortage: 0,
      overage: 0,
    };
    current.received_qty += row.qty;
    if (row.title && row.title !== row.isbn_13) current.title = row.title;
    map.set(row.isbn_13, current);
  }
  const lines = [...map.values()].map((line) => ({
    ...line,
    shortage: Math.max(0, line.expected_qty - line.received_qty),
    overage: Math.max(0, line.received_qty - line.expected_qty),
  }));
  return {
    lines,
    total_expected: lines.reduce((sum, line) => sum + line.expected_qty, 0),
    total_received: lines.reduce((sum, line) => sum + line.received_qty, 0),
    shortage_count: lines.reduce((sum, line) => sum + line.shortage, 0),
    overage_count: lines.reduce((sum, line) => sum + line.overage, 0),
  };
}

export async function exportIngramOrderFile(storeId: string, poId: string) {
  const po = await sqlOne<{ id: string; po_number: string; status: string }>(
    `select id, po_number, status from purchase_orders where store_id = $1 and id = $2`,
    [storeId, poId],
  );
  if (!po) throw Object.assign(new Error("Purchase order not found."), { status: 404 });
  const settings = await loadWholesaleSettings(storeId);
  const account = settings.store_san || settings.ingram_account_number || "";
  const lines = await sql<{ isbn_13: string | null; qty_ordered: number; description: string }>(
    `select isbn_13, qty_ordered, description from purchase_order_lines
      where store_id = $1 and purchase_order_id = $2 order by line_no`,
    [storeId, poId],
  );
  const csv = toCsv(
    ["PO Number", "Account Code", "ISBN-13", "Quantity", "Title"],
    lines.map((line) => [po.po_number, account, line.isbn_13, line.qty_ordered, line.description]),
  );
  return { po, csv };
}

export async function markPurchaseOrderOrdered(storeId: string, poId: string) {
  const po = await sqlOne<{ id: string; status: string }>(
    `update purchase_orders set status = 'ORDERED', updated_at = now()
      where store_id = $1 and id = $2
      returning id, status`,
    [storeId, poId],
  );
  if (!po) throw Object.assign(new Error("Purchase order not found."), { status: 404 });
  return po;
}

function normalizeReceiveLines(input: { lines?: unknown; packing_list?: unknown }): Array<{ isbn_13: string; qty: number; title: string }> {
  const collected: Array<{ isbn_13: string; qty: number; title: string }> = [];
  if (typeof input.packing_list === "string" && input.packing_list.trim()) {
    collected.push(...parsePackingList(input.packing_list));
  }
  if (Array.isArray(input.lines)) {
    for (const item of input.lines) {
      if (!item || typeof item !== "object") continue;
      const row = item as ReceiveLineInput;
      const scan = normalizeScan(String(row.isbn_13 || row.isbn || ""));
      if (!scan.isbn13 || !isValidIsbn13(scan.isbn13)) {
        throw Object.assign(new Error("Each received book needs a valid ISBN."), { status: 400 });
      }
      collected.push({
        isbn_13: scan.isbn13,
        qty: Math.max(1, Math.round(Number(row.qty) || 1)),
        title: typeof row.title === "string" && row.title.trim() ? row.title.trim() : scan.isbn13,
      });
    }
  }
  if (!collected.length) throw Object.assign(new Error("Add at least one received book."), { status: 400 });
  const merged = new Map<string, { isbn_13: string; qty: number; title: string }>();
  for (const row of collected) {
    const current = merged.get(row.isbn_13);
    if (current) current.qty += row.qty;
    else merged.set(row.isbn_13, { ...row });
  }
  return [...merged.values()];
}

export async function receiveShipment(input: {
  storeId: string;
  userSub: string;
  userName: string;
  poId?: string | null;
  cartonNumber?: string | null;
  vendorName?: string | null;
  lines?: unknown;
  packingList?: unknown;
}) {
  const received = normalizeReceiveLines({ lines: input.lines, packing_list: input.packingList });
  return withTransaction(async () => {
    let po: { id: string; po_number: string; vendor_name: string } | null = null;
    let expected: Array<{ isbn_13: string | null; title: string; qty: number; line_id: string; qty_received: number }> = [];
    if (input.poId) {
      po = await sqlOne(
        `select p.id, p.po_number, v.vendor_name
           from purchase_orders p
           join vendors v on v.store_id = p.store_id and v.id = p.vendor_id
          where p.store_id = $1 and p.id = $2`,
        [input.storeId, input.poId],
      );
      if (!po) throw Object.assign(new Error("Purchase order not found."), { status: 404 });
      expected = await sql(
        `select id as line_id, isbn_13, description as title, greatest(qty_ordered - qty_received, 0) as qty, qty_received
           from purchase_order_lines
          where store_id = $1 and purchase_order_id = $2`,
        [input.storeId, po.id],
      );
    }
    const summary = summarizeExpectedReceived(
      expected.map((row) => ({ isbn_13: row.isbn_13, title: row.title, qty: row.qty })),
      received,
    );
    const receipt = await sqlOne<{ id: string }>(
      `insert into shipment_receipts (
         store_id, po_id, carton_number, vendor_name, received_by_sub, received_by_name,
         total_expected, total_received, shortage_count, overage_count, matched_special_orders
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0)
       returning id`,
      [
        input.storeId,
        po?.id ?? null,
        input.cartonNumber || null,
        input.vendorName || po?.vendor_name || "Walk-in box",
        input.userSub,
        input.userName,
        summary.total_expected,
        summary.total_received,
        summary.shortage_count,
        summary.overage_count,
      ],
    );
    const matchedIsbns: string[] = [];
    for (const line of received) {
      let item = await sqlOne<{ id: string; qty_on_hand: number; title: string }>(
        `select id, qty_on_hand, title from catalog_items
          where store_id = $1 and archived_at is null and isbn_13 = $2
          order by updated_at desc limit 1`,
        [input.storeId, line.isbn_13],
      );
      if (!item) {
        item = await sqlOne<{ id: string; qty_on_hand: number; title: string }>(
          `insert into catalog_items (
             store_id, item_type, sku, isbn_13, title, condition_grade, qty_on_hand, metadata_source, shelf_section
           ) values ($1,'book_new',$2,$2,$3,'NEW',$4,'receiving','NEW-RECEIVING')
           returning id, qty_on_hand, title`,
          [input.storeId, line.isbn_13, line.title, line.qty],
        );
      } else {
        const next = await adjustQuantity(input.storeId, item.id, line.qty);
        if (next === null) throw Object.assign(new Error("Could not update on-hand quantity."), { status: 400 });
        item = { ...item, qty_on_hand: next };
      }
      if (item) {
        await writeLedger({
          storeId: input.storeId,
          itemId: item.id,
          delta: line.qty,
          after: item.qty_on_hand,
          reason: "BOX_RECEIPT",
          actor: input.userSub,
          refTable: "shipment_receipts",
          refId: receipt!.id,
        });
      }
      const poLine = expected.find((row) => row.isbn_13 === line.isbn_13);
      if (poLine) {
        await sql(
          `update purchase_order_lines set qty_received = qty_received + $3, catalog_item_id = coalesce(catalog_item_id, $4), updated_at = now()
            where store_id = $1 and id = $2`,
          [input.storeId, poLine.line_id, line.qty, item?.id ?? null],
        );
      }
      const expectedQty = summary.lines.find((row) => row.isbn_13 === line.isbn_13)?.expected_qty ?? 0;
      await sql(
        `insert into shipment_receipt_lines (
           store_id, receipt_id, isbn_13, title, expected_qty, received_qty, catalog_item_id, special_order_matched
         ) values ($1,$2,$3,$4,$5,$6,$7,false)`,
        [input.storeId, receipt!.id, line.isbn_13, item?.title || line.title, expectedQty, line.qty, item?.id ?? null],
      );
      matchedIsbns.push(line.isbn_13);
    }
    for (const line of summary.lines.filter((row) => row.received_qty === 0 && row.expected_qty > 0)) {
      await sql(
        `insert into shipment_receipt_lines (
           store_id, receipt_id, isbn_13, title, expected_qty, received_qty, catalog_item_id, special_order_matched
         ) values ($1,$2,$3,$4,$5,0,null,false)`,
        [input.storeId, receipt!.id, line.isbn_13, line.title, line.expected_qty],
      );
    }
    const matched = await markMatchingSpecialOrdersArrived(input.storeId, matchedIsbns);
    if (matched.length) {
      await sql(
        `update shipment_receipts set matched_special_orders = $3 where store_id = $1 and id = $2`,
        [input.storeId, receipt!.id, matched.length],
      );
      for (const order of matched) {
        if (!order.isbn_13) continue;
        await sql(
          `update shipment_receipt_lines set special_order_matched = true
            where store_id = $1 and receipt_id = $2 and isbn_13 = $3`,
          [input.storeId, receipt!.id, order.isbn_13],
        );
      }
    }
    if (po) {
      const remaining = await sqlOne<{ open: string }>(
        `select count(*)::text as open from purchase_order_lines
          where store_id = $1 and purchase_order_id = $2 and qty_received < qty_ordered`,
        [input.storeId, po.id],
      );
      await sql(
        `update purchase_orders set status = $3, updated_at = now() where store_id = $1 and id = $2`,
        [input.storeId, po.id, Number(remaining?.open ?? 0) === 0 ? "RECEIVED" : "PARTIALLY_RECEIVED"],
      );
    }
    return {
      receipt_id: receipt!.id,
      summary,
      matched_special_orders: matched,
      banner: matched.length ? "Special order arrived — ready to notify customer!" : "",
    };
  });
}
