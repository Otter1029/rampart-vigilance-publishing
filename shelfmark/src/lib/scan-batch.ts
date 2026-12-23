// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { normalizeFloorScan } from "./floor-scan";
import { allocateCode, duplicateCap, onHandCopies, writeLedger, yyyymm } from "./inventory";
import { lookupIsbn } from "./lookup";
import { loadSquareConfig } from "./square";
import { isUuid } from "./http";

export type ScanBatchItem = {
  idempotency_key?: string;
  client_scan_id?: string;
  action?: string;
  raw_barcode?: string;
  normalized_isbn13?: string | null;
  code_type?: string;
  qty_delta?: number;
  shelf_code?: string;
  source?: string;
  scanned_at?: string;
};

export type ScanBatchResult = {
  idempotency_key: string;
  status: "SYNCED" | "NEEDS_REVIEW" | "REJECTED" | "REPLAYED";
  original_status?: string;
  catalog_item_id?: string | null;
  qty_on_hand?: number | null;
  review_reason?: string | null;
  title?: string | null;
};

function shelfParts(code: string | undefined): { section: string | null; bin: string | null } {
  const value = (code ?? "").trim().toUpperCase();
  if (!value) return { section: null, bin: null };
  const match = /^([A-Z]+)-\d+-[A-Z]$/.exec(value);
  return { section: match?.[1] ?? value, bin: value };
}

export async function applyScanBatch(storeId: string, actor: string, scans: ScanBatchItem[]): Promise<ScanBatchResult[]> {
  const results: ScanBatchResult[] = [];
  for (const scan of scans) {
    results.push(await applyOneScan(storeId, actor, scan));
  }
  return results;
}

async function applyOneScan(storeId: string, actor: string, scan: ScanBatchItem): Promise<ScanBatchResult> {
  const key = typeof scan.idempotency_key === "string" ? scan.idempotency_key : "";
  if (!isUuid(key)) {
    return { idempotency_key: key, status: "REJECTED", review_reason: "CONFLICT" };
  }
  const clientScanId = typeof scan.client_scan_id === "string" && scan.client_scan_id.trim()
    ? scan.client_scan_id.trim().slice(0, 80)
    : key;
  const existing = await sqlOne<{
    sync_status: string;
    catalog_item_id: string | null;
    qty_on_hand: number | null;
    review_reason: string | null;
  }>(
    `select sync_status, catalog_item_id, qty_on_hand, review_reason
     from floor_scan_events
     where store_id = $1 and (idempotency_key = $2 or client_scan_id = $3)`,
    [storeId, key, clientScanId],
  );
  if (existing) {
    return {
      idempotency_key: key,
      status: "REPLAYED",
      original_status: existing.sync_status,
      catalog_item_id: existing.catalog_item_id,
      qty_on_hand: existing.qty_on_hand,
      review_reason: existing.review_reason,
    };
  }

  const raw = typeof scan.raw_barcode === "string" ? scan.raw_barcode : "";
  const normalized = normalizeFloorScan(raw);
  const qty = Math.max(1, Math.round(Number(scan.qty_delta ?? 1)));
  const shelf = shelfParts(scan.shelf_code);
  const source = scan.source === "camera" || scan.source === "hid_wedge" || scan.source === "manual" ? scan.source : "manual";

  if (normalized.rejected) {
    await insertScanEvent(storeId, key, clientScanId, raw, normalized.normalized_isbn13, normalized.code_type, qty, shelf.bin, source, actor, "REJECTED", "CONFLICT", null, null);
    return { idempotency_key: key, status: "REJECTED", review_reason: "CONFLICT" };
  }

  if (normalized.code_type === "UNBARCODED") {
    await insertScanEvent(storeId, key, clientScanId, "UNBARCODED", null, "UNBARCODED", qty, shelf.bin, source, actor, "NEEDS_REVIEW", "UNBARCODED_TOTE", null, null);
    return { idempotency_key: key, status: "NEEDS_REVIEW", review_reason: "UNBARCODED_TOTE" };
  }

  const isbn = normalized.normalized_isbn13;
  const lookupCode = isbn || normalized.raw_barcode.replace(/[^0-9Xx]/g, "");
  const local = await sqlOne<{ id: string; item_type: string; qty_on_hand: number; title: string }>(
    `select id, item_type, qty_on_hand, title from catalog_items
     where store_id = $1 and archived_at is null
       and (isbn_13 = $2 or upc = $3 or sku = $3 or plu = $3)
     order by qty_on_hand desc, created_at desc
     limit 1`,
    [storeId, isbn, lookupCode],
  );

  if (local && local.item_type !== "book_used") {
    const next = local.qty_on_hand + qty;
    await sql(`update catalog_items set qty_on_hand = $3, shelf_section = coalesce($4, shelf_section), shelf_bin = coalesce($5, shelf_bin), updated_at = now() where store_id = $1 and id = $2`, [
      storeId, local.id, next, shelf.section, shelf.bin,
    ]);
    await writeLedger({ storeId, itemId: local.id, delta: qty, after: next, reason: "ADJUSTMENT", actor, notes: "Floor scan +1" });
    await insertScanEvent(storeId, key, clientScanId, raw, isbn, normalized.code_type, qty, shelf.bin, source, actor, "SYNCED", null, local.id, next);
    return { idempotency_key: key, status: "SYNCED", catalog_item_id: local.id, qty_on_hand: next, title: local.title };
  }

  if (isbn) {
    const square = await loadSquareConfig(storeId);
    const metadata = await lookupIsbn(isbn, square.googleBooksKey);
    const title = metadata?.title || local?.title || null;
    const onHand = await onHandCopies(storeId, isbn, title || isbn);
    const cap = await duplicateCap(storeId);
    const sku = await allocateCode(
      storeId,
      `used-${yyyymm()}`,
      (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`,
      `select id from catalog_items where store_id = $1 and sku = $2`,
    );
    const created = await sqlOne<{ id: string; qty_on_hand: number }>(
      `insert into catalog_items (
        store_id, item_type, sku, isbn_13, title, author, publisher, publication_year, binding, cover_url, category,
        condition_grade, shelf_section, shelf_bin, retail_price_cents, qty_on_hand, metadata_source, is_sample
      ) values ($1,'book_used',$2,$3,$4,$5,$6,$7,$8,$9,$10,'VG',$11,$12,$13,1,$14,false)
      returning id, qty_on_hand`,
      [
        storeId,
        sku,
        isbn,
        title || `Needs review · ${isbn}`,
        metadata?.author ?? null,
        metadata?.publisher ?? null,
        metadata?.publication_year ?? null,
        metadata?.binding ?? null,
        metadata?.cover_url ?? null,
        metadata?.category ?? null,
        shelf.section,
        shelf.bin,
        metadata?.list_price_cents ?? null,
        metadata?.metadata_source ?? "manual",
      ],
    );
    if (created) {
      await writeLedger({ storeId, itemId: created.id, delta: 1, after: 1, reason: "ADJUSTMENT", actor, notes: "Floor scan used copy" });
    }
    const miss = !metadata;
    const duplicate = onHand + 1 >= cap && onHand >= 1;
    const status = miss || duplicate ? "NEEDS_REVIEW" : "SYNCED";
    const reason = miss ? "METADATA_MISS" : duplicate ? "DUPLICATE_CAP_HIT" : null;
    await insertScanEvent(storeId, key, clientScanId, raw, isbn, normalized.code_type, qty, shelf.bin, source, actor, status, reason, created?.id ?? null, created?.qty_on_hand ?? 1);
    return {
      idempotency_key: key,
      status,
      catalog_item_id: created?.id ?? null,
      qty_on_hand: created?.qty_on_hand ?? 1,
      review_reason: reason,
      title: title || `Needs review · ${isbn}`,
    };
  }

  await insertScanEvent(storeId, key, clientScanId, raw, null, normalized.code_type, qty, shelf.bin, source, actor, "NEEDS_REVIEW", "METADATA_MISS", local?.id ?? null, local?.qty_on_hand ?? null);
  return { idempotency_key: key, status: "NEEDS_REVIEW", review_reason: "METADATA_MISS", catalog_item_id: local?.id ?? null, qty_on_hand: local?.qty_on_hand ?? null };
}

async function insertScanEvent(
  storeId: string,
  key: string,
  clientScanId: string,
  raw: string,
  isbn: string | null,
  codeType: string,
  qty: number,
  shelf: string | null,
  source: string,
  actor: string,
  status: string,
  reason: string | null,
  itemId: string | null,
  qtyOnHand: number | null,
): Promise<void> {
  await sql(
    `insert into floor_scan_events (
      store_id, idempotency_key, client_scan_id, raw_barcode, normalized_isbn13, code_type, qty_delta, shelf_code, source, scanned_by, sync_status, review_reason, catalog_item_id, qty_on_hand
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [storeId, key, clientScanId, raw, isbn, codeType, qty, shelf, source, actor, status, reason, itemId, qtyOnHand],
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
