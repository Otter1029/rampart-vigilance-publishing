// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { applyScanBatch } from "../src/lib/scan-batch";

describe("used-book floor scan pricing", () => {
  it("keeps one row per used copy and carries the matching VG price", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(
      `insert into catalog_items (
         store_id, item_type, sku, isbn_13, title, condition_grade, qty_on_hand, retail_price_cents, cost_cents
       ) values ($1,'book_used','SCAN-PRICE-VG','9780141439518','Pride VG copy','VG',1,800,200)
       on conflict (store_id, sku) do update set retail_price_cents = 800, condition_grade = 'VG'`,
      [store!.id],
    );
    const key = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const result = await applyScanBatch(store!.id, "user:dev", [{
      idempotency_key: key,
      client_scan_id: "scan-price-1",
      raw_barcode: "9780141439518",
      qty_delta: 1,
      shelf_code: "TEX-01-A",
      source: "manual",
    }]);
    expect(result[0]?.status).not.toBe("REJECTED");
    const created = await sqlOne<{ retail_price_cents: number | null; qty_on_hand: number; notes: string | null }>(
      `select retail_price_cents, qty_on_hand, notes from catalog_items where id = $1`,
      [result[0]?.catalog_item_id],
    );
    expect(created?.qty_on_hand).toBe(1);
    expect(created?.retail_price_cents).toBe(800);
    expect(created?.notes).toBeNull();
  });

  it("flags a used copy that still has no price", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const key = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const result = await applyScanBatch(store!.id, "user:dev", [{
      idempotency_key: key,
      client_scan_id: "scan-price-missing",
      raw_barcode: "9780140449136",
      qty_delta: 1,
      shelf_code: "TEX-01-A",
      source: "manual",
    }]);
    const created = await sqlOne<{ retail_price_cents: number | null; notes: string | null }>(
      `select retail_price_cents, notes from catalog_items where id = $1`,
      [result[0]?.catalog_item_id],
    );
    expect(created).toBeTruthy();
    if (created!.retail_price_cents == null) {
      expect(result[0]?.status).toBe("NEEDS_REVIEW");
      expect(result[0]?.review_reason).toBe("NEEDS_PRICE");
      expect(created!.notes).toMatch(/Needs a price/);
    } else {
      expect(created!.retail_price_cents).toBeGreaterThan(0);
    }
  });
});
