// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { queryOne, withTransaction } from "./db";
import { normalizeFloorScan } from "./floor-scan";
import { quoteBuyback, stickerForPrice, suggestCategory } from "./buyback";
import { allocateCode, duplicateCap, onHandCopies, writeLedger, yyyymm } from "./inventory";
import { lookupIsbn, type BookMetadata } from "./lookup";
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
  already_processed?: boolean;
  original_status?: string;
  catalog_item_id?: string | null;
  qty_on_hand?: number | null;
  review_reason?: string | null;
  title?: string | null;
};

type ScanEventRow = {
  sync_status: string;
  catalog_item_id: string | null;
  qty_on_hand: number | null;
  review_reason: string | null;
};

function shelfParts(code: string | undefined): { section: string | null; bin: string | null } {
  const value = (code ?? "").trim().toUpperCase();
  if (!value) return { section: null, bin: null };
  const match = /^([A-Z]+)-\d+-[A-Z]$/.exec(value);
  return { section: match?.[1] ?? value, bin: value };
}

function replayResult(key: string, existing: ScanEventRow): ScanBatchResult {
  return {
    idempotency_key: key,
    status: "REPLAYED",
    already_processed: true,
    original_status: existing.sync_status,
    catalog_item_id: existing.catalog_item_id,
    qty_on_hand: existing.qty_on_hand,
    review_reason: existing.review_reason,
  };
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
  const raw = typeof scan.raw_barcode === "string" ? scan.raw_barcode : "";
  const normalized = normalizeFloorScan(raw);
  const qty = Math.max(1, Math.round(Number(scan.qty_delta ?? 1)));
  const shelf = shelfParts(scan.shelf_code);
  const source = scan.source === "camera" || scan.source === "hid_wedge" || scan.source === "manual" ? scan.source : "manual";

  let metadata: BookMetadata | null = null;
  if (!normalized.rejected && normalized.normalized_isbn13) {
    const square = await loadSquareConfig(storeId);
    metadata = await lookupIsbn(normalized.normalized_isbn13, square.googleBooksKey);
  }

  return withTransaction(async (query) => {
    const claimed = await queryOne<{ id: string }>(
      query,
      `insert into floor_scan_events (
        store_id, idempotency_key, client_scan_id, raw_barcode, normalized_isbn13, code_type,
        qty_delta, shelf_code, source, scanned_by, sync_status
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING')
      on conflict do nothing
      returning id`,
      [
        storeId,
        key,
        clientScanId,
        raw || "UNBARCODED",
        normalized.normalized_isbn13,
        normalized.code_type,
        qty,
        shelf.bin,
        source,
        actor,
      ],
    );
    if (!claimed) {
      const existing = await queryOne<ScanEventRow>(
        query,
        `select sync_status, catalog_item_id, qty_on_hand, review_reason
           from floor_scan_events
          where store_id = $1 and (idempotency_key = $2 or client_scan_id = $3)
          order by created_at asc
          limit 1`,
        [storeId, key, clientScanId],
      );
      if (existing) return replayResult(key, existing);
      return { idempotency_key: key, status: "REPLAYED", already_processed: true, review_reason: "CONFLICT" };
    }

    const finish = async (
      status: ScanBatchResult["status"],
      reason: string | null,
      itemId: string | null,
      qtyOnHand: number | null,
      title: string | null,
    ): Promise<ScanBatchResult> => {
      await query(
        `update floor_scan_events
            set sync_status = $3, review_reason = $4, catalog_item_id = $5, qty_on_hand = $6
          where store_id = $1 and id = $2`,
        [storeId, claimed.id, status, reason, itemId, qtyOnHand],
      );
      return {
        idempotency_key: key,
        status,
        catalog_item_id: itemId,
        qty_on_hand: qtyOnHand,
        review_reason: reason,
        title,
      };
    };

    if (normalized.rejected) {
      return finish("REJECTED", "CONFLICT", null, null, null);
    }
    if (normalized.code_type === "UNBARCODED") {
      return finish("NEEDS_REVIEW", "UNBARCODED_TOTE", null, null, null);
    }

    const isbn = normalized.normalized_isbn13;
    const lookupCode = isbn || normalized.raw_barcode.replace(/[^0-9Xx]/g, "");
    const local = await queryOne<{ id: string; item_type: string; qty_on_hand: number; title: string }>(
      query,
      `select id, item_type, qty_on_hand, title from catalog_items
       where store_id = $1 and archived_at is null
         and (isbn_13 = $2 or upc = $3 or sku = $3 or plu = $3)
       order by qty_on_hand desc, created_at desc
       limit 1`,
      [storeId, isbn, lookupCode],
    );

    if (local && local.item_type !== "book_used") {
      const updated = await queryOne<{ qty_on_hand: number }>(
        query,
        `update catalog_items
            set qty_on_hand = qty_on_hand + $3,
                shelf_section = coalesce($4, shelf_section),
                shelf_bin = coalesce($5, shelf_bin),
                updated_at = now()
          where store_id = $1 and id = $2
          returning qty_on_hand`,
        [storeId, local.id, qty, shelf.section, shelf.bin],
      );
      const next = updated?.qty_on_hand ?? local.qty_on_hand + qty;
      await writeLedger({ storeId, itemId: local.id, delta: qty, after: next, reason: "ADJUSTMENT", actor, notes: "Floor scan +1" }, query);
      return finish("SYNCED", null, local.id, next, local.title);
    }

    if (isbn) {
      const title = metadata?.title || local?.title || null;
      const onHand = await onHandCopies(storeId, isbn, title || isbn, query);
      const cap = await duplicateCap(storeId, query);
      const pricedMatch = await queryOne<{ retail_price_cents: number; cost_cents: number | null; buyback_category: string | null }>(
        query,
        `select retail_price_cents, cost_cents, buyback_category
           from catalog_items
          where store_id = $1 and archived_at is null and item_type = 'book_used'
            and isbn_13 = $2 and condition_grade = 'VG' and retail_price_cents is not null and retail_price_cents > 0
          order by updated_at desc
          limit 1`,
        [storeId, isbn],
      );
      let retailPrice = pricedMatch?.retail_price_cents ?? null;
      if (retailPrice == null && metadata?.list_price_cents) {
        retailPrice = quoteBuyback({
          grade: "VG",
          category: suggestCategory(title || isbn, metadata.category),
          listCents: metadata.list_price_cents,
          onHand,
        }).shelfPriceCents;
      }
      const needsPrice = retailPrice == null || retailPrice <= 0;
      const sticker = retailPrice && retailPrice > 0 ? stickerForPrice(retailPrice) : null;
      const sku = await allocateCode(
        storeId,
        `used-${yyyymm()}`,
        (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`,
        `select id from catalog_items where store_id = $1 and sku = $2`,
        query,
      );
      const created = await queryOne<{ id: string; qty_on_hand: number }>(
        query,
        `insert into catalog_items (
          store_id, item_type, sku, isbn_13, title, author, publisher, publication_year, binding, cover_url, category,
          condition_grade, buyback_category, sticker_tier, square_pos_sku, shelf_section, shelf_bin, cost_cents,
          retail_price_cents, qty_on_hand, metadata_source, is_sample, notes
        ) values ($1,'book_used',$2,$3,$4,$5,$6,$7,$8,$9,$10,'VG',$11,$12,$13,$14,$15,$16,$17,1,$18,false,$19)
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
          pricedMatch?.buyback_category ?? (title ? suggestCategory(title, metadata?.category) : null),
          sticker?.tier ?? "NONE",
          sticker?.squareSku ?? null,
          shelf.section,
          shelf.bin,
          pricedMatch?.cost_cents ?? null,
          needsPrice ? null : retailPrice,
          metadata?.metadata_source ?? "manual",
          needsPrice ? "Needs a price before sale." : null,
        ],
      );
      if (created) {
        await writeLedger({ storeId, itemId: created.id, delta: 1, after: 1, reason: "ADJUSTMENT", actor, notes: "Floor scan used copy" }, query);
      }
      const miss = !metadata;
      const duplicate = onHand + 1 >= cap && onHand >= 1;
      const status = miss || duplicate || needsPrice ? "NEEDS_REVIEW" : "SYNCED";
      const reason = needsPrice ? "NEEDS_PRICE" : miss ? "METADATA_MISS" : duplicate ? "DUPLICATE_CAP_HIT" : null;
      return finish(status, reason, created?.id ?? null, created?.qty_on_hand ?? 1, title || `Needs review · ${isbn}`);
    }

    return finish("NEEDS_REVIEW", "METADATA_MISS", local?.id ?? null, local?.qty_on_hand ?? null, local?.title ?? null);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
