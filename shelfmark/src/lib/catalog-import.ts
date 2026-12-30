// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { estimateOnlineNet } from "./buyback";
import { sql, sqlOne } from "./db";
import { allocateCode, allocateOnlineSku, writeLedger, yyyymm } from "./inventory";
import { normalizeScan } from "./isbn";
import { dollarsToCents } from "./money";

export type ImportRowInput = Record<string, string>;

export type ImportPreviewRow = {
  line: number;
  sku: string;
  isbn_13: string | null;
  title: string;
  action: "INSERT" | "UPDATE" | "SKIP";
  errors: string[];
  qty_on_hand: number;
  retail_price_cents: number | null;
  online_list_price_cents: number | null;
  buyer_condition_note: string | null;
  item_type: string;
  condition_grade: string | null;
};

const ITEM_TYPES = new Set([
  "book_new",
  "book_used",
  "coffee_beverage",
  "pastry_bakery",
  "convenience_packaged",
  "merch_gift",
  "supply_back_of_house",
]);
const GRADES = new Set(["NEW", "LN", "VG", "G", "A", "REJECT_DONATE"]);

export function parseCsv(text: string): { headers: string[]; rows: ImportRowInput[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = splitCsvLine(lines[0]).map((header) => header.trim().toLowerCase().replace(/\s+/g, "_"));
  const rows = lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: ImportRowInput = {};
    headers.forEach((header, index) => {
      row[header] = (cells[index] ?? "").trim();
    });
    return row;
  });
  return { headers, rows };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function moneyCents(row: ImportRowInput, centsKey: string, dollarsKey: string): number | null {
  if (row[centsKey]) {
    const value = Number(row[centsKey]);
    return Number.isFinite(value) ? Math.round(value) : null;
  }
  if (row[dollarsKey]) return dollarsToCents(row[dollarsKey]);
  return null;
}

export async function previewCatalogImport(storeId: string, rows: ImportRowInput[]): Promise<ImportPreviewRow[]> {
  const preview: ImportPreviewRow[] = [];
  for (const [index, row] of rows.entries()) {
    preview.push(await previewOne(storeId, row, index + 2));
  }
  return preview;
}

async function previewOne(storeId: string, row: ImportRowInput, line: number): Promise<ImportPreviewRow> {
  const errors: string[] = [];
  const title = (row.title || "").trim();
  if (!title) errors.push("Title is required.");
  const itemType = (row.item_type || "book_new").trim() || "book_new";
  if (!ITEM_TYPES.has(itemType)) errors.push("Unknown item type.");
  let isbn13 = (row.isbn_13 || row.isbn || "").trim() || null;
  if (isbn13) {
    const scan = normalizeScan(isbn13);
    if (scan.checkDigitFailed || !scan.isbn13) errors.push("ISBN check digit failed.");
    else isbn13 = scan.isbn13;
  }
  const condition = (row.condition_grade || (itemType === "book_used" ? "VG" : itemType === "book_new" ? "NEW" : "")).trim() || null;
  if (condition && !GRADES.has(condition)) errors.push("Unknown condition grade.");
  if (itemType === "book_used" && condition === "NEW") errors.push("Used books need a used condition grade.");
  const qty = Math.max(0, Math.round(Number(row.qty_on_hand || row.quantity || "1")));
  if (!Number.isFinite(qty)) errors.push("Quantity must be a number.");
  const retail = moneyCents(row, "retail_price_cents", "retail_price") ?? moneyCents(row, "price_cents", "price");
  if (retail !== null && retail < 0) errors.push("Shelf price cannot be negative.");
  const online = moneyCents(row, "online_list_price_cents", "online_list_price");
  if (online !== null && online < 0) errors.push("Online list price cannot be negative.");
  const sku = (row.sku || isbn13 || "").trim();
  const bySku = sku
    ? await sqlOne<{ id: string }>(
      `select id from catalog_items where store_id = $1 and archived_at is null and sku = $2 limit 1`,
      [storeId, sku],
    )
    : null;
  const existing = bySku ?? (isbn13 && itemType !== "book_used"
    ? await sqlOne<{ id: string }>(
      `select id from catalog_items where store_id = $1 and archived_at is null and isbn_13 = $2 and item_type <> 'book_used' limit 1`,
      [storeId, isbn13],
    )
    : null);
  return {
    line,
    sku,
    isbn_13: isbn13,
    title,
    action: errors.length ? "SKIP" : existing ? "UPDATE" : "INSERT",
    errors,
    qty_on_hand: Number.isFinite(qty) ? qty : 0,
    retail_price_cents: retail,
    online_list_price_cents: online,
    buyer_condition_note: (row.buyer_condition_note || row.condition_note || "").trim() || null,
    item_type: itemType,
    condition_grade: condition,
  };
}

export async function commitCatalogImport(
  storeId: string,
  actor: string,
  rows: ImportRowInput[],
): Promise<{ inserted: number; updated: number; skipped: number; preview: ImportPreviewRow[] }> {
  const preview = await previewCatalogImport(storeId, rows);
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  for (const [index, item] of preview.entries()) {
    if (item.action === "SKIP") {
      skipped += 1;
      continue;
    }
    const source = rows[index];
    if (item.action === "UPDATE") {
      const existing = await sqlOne<{ id: string; qty_on_hand: number }>(
        `select id, qty_on_hand from catalog_items
          where store_id = $1 and archived_at is null
            and (sku = $2 or ($3::text is not null and isbn_13 = $3 and item_type <> 'book_used'))
          limit 1`,
        [storeId, item.sku, item.isbn_13],
      );
      if (!existing) {
        skipped += 1;
        continue;
      }
      await sql(
        `update catalog_items
            set title = $3,
                author = coalesce(nullif($4,''), author),
                qty_on_hand = $5,
                retail_price_cents = coalesce($6, retail_price_cents),
                online_list_price_cents = coalesce($7, online_list_price_cents),
                buyer_condition_note = coalesce($8, buyer_condition_note),
                condition_grade = coalesce($9, condition_grade),
                updated_at = now()
          where store_id = $1 and id = $2`,
        [
          storeId,
          existing.id,
          item.title,
          source.author || "",
          item.qty_on_hand,
          item.retail_price_cents,
          item.online_list_price_cents,
          item.buyer_condition_note,
          item.condition_grade,
        ],
      );
      if (existing.qty_on_hand !== item.qty_on_hand) {
        await writeLedger({
          storeId,
          itemId: existing.id,
          delta: item.qty_on_hand - existing.qty_on_hand,
          after: item.qty_on_hand,
          reason: "ADJUSTMENT",
          actor,
          notes: "Bulk CSV import upsert",
        });
      }
      updated += 1;
      continue;
    }

    let sku = item.sku;
    if (!sku) {
      sku = item.item_type === "book_used"
        ? await allocateCode(storeId, `used-${yyyymm()}`, (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`, `select id from catalog_items where store_id = $1 and sku = $2`)
        : item.isbn_13 || `SKU-${Date.now()}-${index}`;
    }
    const onlineEligible = source.online_eligible === "true" || source.online_eligible === "1" || source.online_eligible === "Y";
    const channel = (source.online_channel || "").toUpperCase();
    let onlineSku: string | null = null;
    let estimated: number | null = null;
    const onlinePrice = item.online_list_price_cents ?? item.retail_price_cents;
    if (onlineEligible && (channel === "AMZ" || channel === "EBY" || channel === "ABE") && onlinePrice !== null) {
      estimated = estimateOnlineNet(onlinePrice);
      if (estimated >= 800) onlineSku = await allocateOnlineSku(storeId, channel);
    }
    const created = await sqlOne<{ id: string }>(
      `insert into catalog_items (
        store_id, item_type, sku, isbn_13, title, author, condition_grade, qty_on_hand,
        retail_price_cents, online_list_price_cents, buyer_condition_note, online_eligible,
        online_channels, estimated_online_net_cents, online_status, online_sku, metadata_source, is_sample
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'manual',false)
      returning id`,
      [
        storeId,
        item.item_type,
        sku,
        item.isbn_13,
        item.title,
        source.author || null,
        item.condition_grade,
        item.qty_on_hand,
        item.retail_price_cents,
        item.online_list_price_cents,
        item.buyer_condition_note,
        Boolean(onlineSku),
        onlineSku ? [channel] : [],
        estimated,
        onlineSku ? "DRAFT_READY" : "IN_STORE_ONLY",
        onlineSku,
      ],
    );
    if (created && item.qty_on_hand > 0) {
      await writeLedger({
        storeId,
        itemId: created.id,
        delta: item.qty_on_hand,
        after: item.qty_on_hand,
        reason: "ADJUSTMENT",
        actor,
        notes: "Bulk CSV import insert",
      });
    }
    inserted += 1;
  }
  return { inserted, updated, skipped, preview };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
