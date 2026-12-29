// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshStoreIntelligence } from "../src/lib/intelligence-engine";
import { recalcFromComp } from "../src/lib/pricing-comps";
import {
  claimAiPricingAttempt,
  pricingModelName,
  pricingOutputTokenLimit,
  setPricingFetchForTests,
  setPricingModelClientForTests,
  suggestPriceWithModel,
} from "../src/lib/pricing-model";
import { sql, sqlOne } from "../src/lib/db";
import { ensureStoreReady } from "../src/lib/seed";

afterEach(() => {
  setPricingModelClientForTests(null);
  setPricingFetchForTests(null);
  delete process.env.XAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.XAI_PRICING_MODEL;
  delete process.env.OPENAI_PRICING_MODEL;
  vi.restoreAllMocks();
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

  it("defaults xAI to grok-4.3 and lets the model name be overridden", () => {
    process.env.XAI_API_KEY = "test-xai-key";
    expect(pricingModelName()).toBe("grok-4.3");
    process.env.XAI_PRICING_MODEL = "grok-4.3-latest";
    expect(pricingModelName()).toBe("grok-4.3-latest");
    expect(pricingOutputTokenLimit()).toBe(120);
  });

  it("counts a failed provider call against the daily cap and keeps the rule-based path", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(`delete from pricing_ai_usage where store_id = $1`, [store!.id]);
    process.env.XAI_API_KEY = "test-xai-key";
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let sent: Record<string, unknown> | null = null;
    setPricingFetchForTests(async (_url, init) => {
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response("nope", { status: 503, statusText: "Service Unavailable" });
    });
    const result = await suggestPriceWithModel(store!.id, {
      title: "Lone Star",
      condition: "VG",
      currentPriceCents: 800,
      copies: 1,
      comps: [{ source: "manual", price_cents: 1800 }],
      floorCents: 800,
    });
    expect(result).toBeNull();
    expect(sent).toMatchObject({
      model: "grok-4.3",
      reasoning_effort: "none",
      max_completion_tokens: 120,
      response_format: { type: "json_object" },
    });
    const used = await sqlOne<{ call_count: number }>(
      `select call_count from pricing_ai_usage where store_id = $1 and usage_date = current_date`,
      [store!.id],
    );
    expect(used?.call_count).toBe(1);
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).toContain("pricing model call failed");
    expect(logged).toContain("503");
    expect(logged).not.toContain("test-xai-key");
    expect(logged).not.toContain("Lone Star");
    expect(logged).not.toContain(store!.id);
  });

  it("holds the daily cap under simultaneous claims", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(`delete from pricing_ai_usage where store_id = $1`, [store!.id]);
    await sql(`update store_settings set ai_pricing_daily_cap = 3 where store_id = $1`, [store!.id]);
    const claims = await Promise.all(Array.from({ length: 8 }, () => claimAiPricingAttempt(store!.id)));
    expect(claims.filter(Boolean)).toHaveLength(3);
    const used = await sqlOne<{ call_count: number }>(
      `select call_count from pricing_ai_usage where store_id = $1 and usage_date = current_date`,
      [store!.id],
    );
    expect(used?.call_count).toBe(3);
    await sql(`update store_settings set ai_pricing_daily_cap = 40 where store_id = $1`, [store!.id]);
  });

  it("keeps the duplicate cap as a buying rule while still using a manual comp for resale", () => {
    const quote = recalcFromComp({ priceCents: 2400, grade: "VG", category: "CLASSICS_LITERARY", onHand: 3 });
    expect(quote.suggested_resale_cents).toBeGreaterThan(100);
    expect(quote.duplicate_cap_hit).toBe(true);
    expect(quote.duplicate_cap_note).toMatch(/buying rule/);
  });
});
