// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  adviseUsedBookPrice,
  applyMarkdownBatch,
  applyPricingDecision,
  ingramDraftPoCsv,
  refreshStoreIntelligence,
  reorderScore,
  revertMarkdownBatch,
  suggestedOrderQty,
} from "../src/lib/intelligence-engine";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { mutationGuard } from "../src/lib/request-guard";
import { canWriteReorder } from "../src/lib/intelligence-access";
import { csvEscape } from "../src/lib/money";

async function migratedDb() {
  const db = new PGlite();
  for (const file of [
    "001_init.sql",
    "002_online_price_and_images.sql",
    "003_crm_chat_loyalty_fundraiser.sql",
    "004_release_gate_m2.sql",
    "005_flagship_public_email.sql",
    "006_widget_key_plain.sql",
    "007_m3_square_sync_and_api.sql",
    "008_m4_customer_portal.sql",
    "009_m4_app_role_grants.sql",
    "010_m5_website_social_embeds.sql",
    "011_m5_channel_rls_writes.sql",
    "012_m6_white_label.sql",
    "013_m7_store_cutover_and_exports.sql",
    "014_m7_scan_idempotency_and_quarantine_scope.sql",
    "015_public_rate_limits.sql",
    "016_m8_ai_pricing_reorder.sql",
  ]) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

describe("milestone 8 pricing, reorder, and dead-stock intelligence", () => {
  it("forces row security on the four intelligence tables and hides another tenant", async () => {
    const db = await migratedDb();
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('pricing_recommendations','reorder_rules','reorder_suggestions','markdown_batches')`,
    );
    expect(forced.rows).toHaveLength(4);
    expect(forced.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const flagship = await db.query<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const other = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-b-m8','B','B','B') returning id`,
    );
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER')`,
      [flagship.rows[0].id, other.rows[0].id],
    );
    const item = await db.query<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1,'book_used','M8-RLS-1','Tenant Book',1,800,'VG') returning id`,
      [flagship.rows[0].id],
    );
    await db.query(
      `insert into pricing_recommendations (
        store_id, catalog_item_id, current_price_cents, suggested_cents, margin_floor_cents, flag, rationale, status
      ) values ($1,$2,800,900,800,'BASELINE','Baseline shelf price.','PENDING')`,
      [flagship.rows[0].id, item.rows[0].id],
    );
    await db.query(
      `insert into reorder_rules (store_id, catalog_item_id, min_par_qty, target_par_qty, status)
       values ($1,$2,1,2,'ACTIVE')`,
      [flagship.rows[0].id, item.rows[0].id],
    );
    await db.query(
      `insert into reorder_suggestions (
        store_id, catalog_item_id, title, suggested_order_qty, rationale, status
      ) values ($1,$2,'Tenant Book',2,'Order two.','OPEN')`,
      [flagship.rows[0].id, item.rows[0].id],
    );
    await db.query(
      `insert into markdown_batches (store_id, aging_days, status, item_count, snapshot, preview)
       values ($1,90,'DRAFT',1,'[]'::jsonb,'{}'::jsonb)`,
      [flagship.rows[0].id],
    );

    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [other.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    for (const table of ["pricing_recommendations", "reorder_rules", "reorder_suggestions", "markdown_batches"]) {
      const hidden = await db.query(`select id from ${table}`);
      expect(hidden.rows).toEqual([]);
    }
    await db.query(`select set_config('app.current_store_id', $1, false)`, [other.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    await expect(db.query(
      `insert into pricing_recommendations (
        store_id, catalog_item_id, current_price_cents, suggested_cents, margin_floor_cents, flag, rationale, status
      ) values ($1,$2,800,900,800,'BASELINE','Cross tenant write.','PENDING')`,
      [flagship.rows[0].id, item.rows[0].id],
    )).rejects.toThrow();
    await db.query(`select set_config('app.current_store_id', $1, false)`, [flagship.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:a', false)`);
    const visible = await db.query(`select id from pricing_recommendations`);
    expect(visible.rows).toHaveLength(1);
    await db.close();
  });

  it("prices used books from comps, overstock, and the hard floor without writing catalog prices", () => {
    expect(reorderScore(2, 4, 1)).toBe(11);
    expect(suggestedOrderQty(4, 1, 2)).toBe(5);
    const overstock = adviseUsedBookPrice({
      title: "Overstock History",
      currentPriceCents: 1200,
      copies: 3,
      compMedianCents: 2000,
      buybackCostCents: 200,
      marginFloorCents: 800,
      grade: "VG",
      category: "HILL_COUNTRY_TEXAS_HISTORY",
    });
    expect(overstock.flag).toBe("OVERSTOCK");
    expect(overstock.suggested_cents).toBeGreaterThanOrEqual(800);
    const gem = adviseUsedBookPrice({
      title: "Lone Copy",
      currentPriceCents: 800,
      copies: 1,
      compMedianCents: 1600,
      buybackCostCents: 200,
      marginFloorCents: 800,
      grade: "VG",
      category: "CLASSICS_LITERARY",
    });
    expect(gem.underpriced_gem).toBe(true);
    expect(gem.suggested_cents).toBeGreaterThanOrEqual(800);
    const floor = adviseUsedBookPrice({
      title: "Cheap Copy",
      currentPriceCents: 200,
      copies: 1,
      compMedianCents: 500,
      buybackCostCents: 600,
      marginFloorCents: 800,
      grade: "G",
      category: "OTHER",
    });
    expect(floor.suggested_cents).toBeGreaterThanOrEqual(1200);
    const hold = adviseUsedBookPrice({
      title: "Already Fair",
      currentPriceCents: 1800,
      copies: 1,
      compMedianCents: null,
      buybackCostCents: 300,
      marginFloorCents: 800,
      grade: "LN",
      category: "CLASSICS_LITERARY",
    });
    expect(hold.suggested_cents).toBe(1800);
  });

  it("escapes Ingram draft PO formula injection", () => {
    const csv = ingramDraftPoCsv([
      { isbn: "9780306809422", qty: 2, title: "=CMD()", vendor: "+Ingram", estUnitCostCents: 400 },
      { isbn: "9780061120084", qty: 1, title: "@SUM(A1)", vendor: "-Bad", estUnitCostCents: 300 },
      { isbn: "9780140449136", qty: 1, title: "\tTab", vendor: "Ingram Content Group", estUnitCostCents: null },
      { isbn: "9780140449136", qty: 1, title: "\rReturn", vendor: "Ingram Content Group", estUnitCostCents: null },
    ]);
    expect(csv.split("\n")[0]).toBe("ISBN,Qty,Title,Vendor,Est_Unit_Cost");
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'+Ingram");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("'-Bad");
    expect(csv).toContain("'\tTab");
    expect(csv).toContain("'\rReturn");
    const spaced = ingramDraftPoCsv([
      { isbn: "9780306809422", qty: 1, title: "  =CMD()", vendor: "  +Ingram", estUnitCostCents: 400 },
      { isbn: "9780061120084", qty: 1, title: "\t@SUM(A1)", vendor: "  -Bad", estUnitCostCents: 300 },
    ]);
    expect(spaced).toContain("'  =CMD()");
    expect(spaced).toContain("'  +Ingram");
    expect(spaced).toContain("'\t@SUM(A1)");
    expect(spaced).toContain("'  -Bad");
    expect(csvEscape("  =1+1")).toBe("'  =1+1");
  });

  it("rejects cross-origin Origin headers without Sec-Fetch-Site on state-changing routes", async () => {
    const paths: Array<[string, string]> = [
      ["POST", "/api/v1/staff/intelligence/refresh"],
      ["POST", "/api/v1/staff/intelligence/markdowns"],
      ["PATCH", "/api/v1/staff/intelligence/pricing/11111111-1111-4111-8111-111111111111"],
      ["POST", "/api/catalog"],
    ];
    for (const [method, path] of paths) {
      const blocked = await mutationGuard(new Request(`http://127.0.0.1:43123${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
          host: "127.0.0.1:43123",
          "x-cypressbound-csrf": "cypressbound",
        },
        body: "{}",
      }));
      expect(blocked?.status).toBe(403);
    }
    const allowed = await mutationGuard(new Request("http://127.0.0.1:43123/api/v1/staff/intelligence/refresh", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:43123",
        host: "127.0.0.1:43123",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "{}",
    }));
    expect(allowed).toBeNull();
    expect(canWriteReorder("OWNER")).toBe(true);
    expect(canWriteReorder("CO_OWNER_MANAGER")).toBe(true);
    expect(canWriteReorder("STAFF")).toBe(true);
    expect(canWriteReorder("CLERK")).toBe(false);
  });

  it("accepts a pricing recommendation atomically and rejects a price under the margin floor", async () => {
    clearTenantContext();
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", store!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", store!.id, "Dev Viewer"],
      );
    }
    const item = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, isbn_13, qty_on_hand, retail_price_cents, cost_cents, condition_grade)
       values ($1,'book_used',$2,'M8 Accept Book','9780140449136',1,800,200,'VG')
       returning id`,
      [store!.id, `M8-ACC-${crypto.randomUUID().slice(0, 8)}`],
    );
    const rec = await sqlOne<{ id: string }>(
      `insert into pricing_recommendations (
        store_id, catalog_item_id, current_price_cents, suggested_cents, margin_floor_cents, buyback_cost_cents, flag, rationale, status
      ) values ($1,$2,800,1000,800,200,'BASELINE','The shop baseline is $10.00.','PENDING')
      returning id`,
      [store!.id, item!.id],
    );
    const accepted = await applyPricingDecision({
      storeId: store!.id,
      recommendationId: rec!.id,
      actor: "user:dev",
      status: "ACCEPTED",
    });
    expect(accepted).toMatchObject({ ok: true, price_cents: 1000 });
    const priced = await sqlOne<{ retail_price_cents: number }>(`select retail_price_cents from catalog_items where id = $1`, [item!.id]);
    expect(priced?.retail_price_cents).toBe(1000);
    const log = await sqlOne<{ kind: string }>(
      `select kind from sync_log where store_id = $1 and kind = 'pricing_recommendation' order by created_at desc limit 1`,
      [store!.id],
    );
    expect(log?.kind).toBe("pricing_recommendation");

    const low = await sqlOne<{ id: string }>(
      `insert into pricing_recommendations (
        store_id, catalog_item_id, current_price_cents, suggested_cents, margin_floor_cents, buyback_cost_cents, flag, rationale, status
      ) values ($1,$2,1000,1000,800,200,'BASELINE','Hold the floor.','PENDING')
      returning id`,
      [store!.id, item!.id],
    );
    const rejected = await applyPricingDecision({
      storeId: store!.id,
      recommendationId: low!.id,
      actor: "user:dev",
      status: "OVERRIDDEN",
      overrideCents: 500,
    });
    expect(rejected).toMatchObject({ status: 400 });
    const unchanged = await sqlOne<{ retail_price_cents: number }>(`select retail_price_cents from catalog_items where id = $1`, [item!.id]);
    expect(unchanged?.retail_price_cents).toBe(1000);
    const stillPending = await sqlOne<{ status: string }>(`select status from pricing_recommendations where id = $1`, [low!.id]);
    expect(stillPending?.status).toBe("PENDING");

    const { PATCH } = await import("../src/app/api/v1/staff/intelligence/pricing/[id]/route");
    const response = await PATCH(
      new Request(`http://127.0.0.1:43123/api/v1/staff/intelligence/pricing/${low!.id}?store=the-printed-page-ingram`, {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ status: "OVERRIDDEN", override_cents: 400 }),
      }),
      { params: Promise.resolve({ id: low!.id }) },
    );
    expect(response.status).toBe(400);
  });

  it("applies a markdown batch and restores the exact prior prices on revert", async () => {
    clearTenantContext();
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const item = await sqlOne<{ id: string; retail_price_cents: number }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, cost_cents, condition_grade, created_at)
       values ($1,'book_used',$2,'M8 Aged Book',1,1500,300,'VG', now() - interval '120 days')
       returning id, retail_price_cents`,
      [store!.id, `M8-AGE-${crypto.randomUUID().slice(0, 8)}`],
    );
    await refreshStoreIntelligence(store!.id, "user:dev");
    const batch = await sqlOne<{ id: string; snapshot: Array<{ catalog_item_id: string; retail_price_cents: number }> | string }>(
      `select id, snapshot from markdown_batches
        where store_id = $1 and status = 'DRAFT' and aging_days = 90
        order by created_at desc limit 1`,
      [store!.id],
    );
    expect(batch?.id).toBeTruthy();
    const applied = await applyMarkdownBatch(store!.id, batch!.id, "user:dev");
    expect(applied).toMatchObject({ ok: true });
    const marked = await sqlOne<{ retail_price_cents: number }>(`select retail_price_cents from catalog_items where id = $1`, [item!.id]);
    expect(marked?.retail_price_cents).toBeLessThan(1500);
    const reverted = await revertMarkdownBatch(store!.id, batch!.id, "user:dev");
    expect(reverted).toMatchObject({ ok: true });
    const restored = await sqlOne<{ retail_price_cents: number }>(`select retail_price_cents from catalog_items where id = $1`, [item!.id]);
    expect(restored?.retail_price_cents).toBe(1500);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
