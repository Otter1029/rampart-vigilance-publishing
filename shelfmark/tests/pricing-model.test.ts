// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { refreshStoreIntelligence } from "../src/lib/intelligence-engine";
import { recalcFromComp } from "../src/lib/pricing-comps";
import { setPricingModelClientForTests } from "../src/lib/pricing-model";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";

afterEach(() => {
  setPricingModelClientForTests(null);
});

describe("model-backed pricing", () => {
  it("uses a mocked model response and labels it as AI", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(
      `insert into catalog_items (
         store_id, item_type, sku, isbn_13, title, condition_grade, qty_on_hand, retail_price_cents, cost_cents
       ) values ($1,'book_used','AI-PRICE-1','9780141439518','AI priced copy','VG',1,500,200)
       on conflict (store_id, sku) do update set retail_price_cents = 500, qty_on_hand = 1`,
      [store!.id],
    );
    await sql(
      `insert into isbn_market_comps (store_id, isbn13, source, price_cents, url, fetched_at, expires_at)
       values ($1,'9780141439518','manual',1800,null, now(), now() + interval '24 hours')
       on conflict (store_id, isbn13, source) do update set price_cents = 1800, expires_at = now() + interval '24 hours'`,
      [store!.id],
    );
    setPricingModelClientForTests(async (input) => {
      if (input.title !== "AI priced copy") return null;
      expect(input.comps.some((comp) => comp.source === "manual" && comp.price_cents === 1800)).toBe(true);
      return { suggested_cents: 900, rationale: "One copy and a recorded manual comp support a higher shelf price." };
    });
    await refreshStoreIntelligence(store!.id, "user:dev");
    const row = await sqlOne<{ suggested_cents: number; rationale: string; advice_source: string; status: string }>(
      `select r.suggested_cents, r.rationale, r.advice_source, r.status
         from pricing_recommendations r
         join catalog_items c on c.id = r.catalog_item_id
        where r.store_id = $1 and c.sku = 'AI-PRICE-1' and r.status = 'PENDING'`,
      [store!.id],
    );
    expect(row).toMatchObject({ suggested_cents: 900, advice_source: "ai", status: "PENDING" });
    expect(row?.rationale).toMatch(/^AI suggestion/);
    const price = await sqlOne<{ retail_price_cents: number }>(`select retail_price_cents from catalog_items where store_id = $1 and sku = 'AI-PRICE-1'`, [store!.id]);
    expect(price?.retail_price_cents).toBe(500);
  });

  it("falls back to rule-based advice when the model client fails", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    setPricingModelClientForTests(async () => null);
    await refreshStoreIntelligence(store!.id, "user:dev");
    const row = await sqlOne<{ rationale: string; advice_source: string }>(
      `select rationale, advice_source from pricing_recommendations where store_id = $1 and status = 'PENDING' limit 1`,
      [store!.id],
    );
    if (row) {
      expect(row.advice_source).toBe("rule-based");
      expect(row.rationale).toMatch(/^Rule-based suggestion/);
    }
  });

  it("keeps the duplicate cap as a buying rule while still using a manual comp for resale", () => {
    const quote = recalcFromComp({ priceCents: 2400, grade: "VG", category: "CLASSICS_LITERARY", onHand: 3 });
    expect(quote.suggested_resale_cents).toBeGreaterThan(100);
    expect(quote.duplicate_cap_hit).toBe(true);
    expect(quote.duplicate_cap_note).toMatch(/buying rule/);
  });
});
