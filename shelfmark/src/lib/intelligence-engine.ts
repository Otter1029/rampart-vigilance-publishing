// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { quoteBuyback, suggestCategory, type BuybackCategory, type UsedGrade } from "./buyback";
import { sql, sqlOne, withTransaction, type SqlQuery } from "./db";
import { csvEscape, formatMoney, toCsv } from "./money";
import { suggestPriceWithModel } from "./pricing-model";

export const MARKDOWN_BUCKETS = [90, 180, 365] as const;
export type MarkdownBucket = (typeof MARKDOWN_BUCKETS)[number];

const MARKDOWN_BPS: Record<MarkdownBucket, number> = { 90: 1000, 180: 2500, 365: 4000 };

export type PricingAdvice = {
  suggested_cents: number;
  flag: "BASELINE" | "OVERSTOCK" | "UNDERPRICED_GEM" | "FLOOR";
  rationale: string;
  underpriced_gem: boolean;
};

export function medianCents(values: number[]): number | null {
  const priced = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (priced.length === 0) return null;
  const mid = Math.floor(priced.length / 2);
  if (priced.length % 2 === 1) return priced[mid] ?? null;
  return Math.round(((priced[mid - 1] ?? 0) + (priced[mid] ?? 0)) / 2);
}

export function priceFloorCents(marginFloorCents: number, buybackCostCents: number): number {
  return Math.max(marginFloorCents, buybackCostCents * 2);
}

export function adviseUsedBookPrice(input: {
  title: string;
  currentPriceCents: number;
  copies: number;
  compMedianCents: number | null;
  buybackCostCents: number;
  marginFloorCents: number;
  grade?: string | null;
  category?: string | null;
}): PricingAdvice {
  const grade = (input.grade === "LN" || input.grade === "VG" || input.grade === "G" || input.grade === "A" ? input.grade : "VG") as UsedGrade;
  const category = (input.category as BuybackCategory | null) || suggestCategory(input.title, input.category);
  const listCents = input.compMedianCents && input.compMedianCents > 0 ? input.compMedianCents : Math.max(input.currentPriceCents, 500);
  const baseline = quoteBuyback({
    grade,
    category,
    listCents,
    onHand: Math.max(0, input.copies - 1),
    listPriceAssumed: !input.compMedianCents,
  }).shelfPriceCents;
  let suggested = input.currentPriceCents;
  let flag: PricingAdvice["flag"] = "BASELINE";
  const reasons: string[] = [];
  if (input.compMedianCents) {
    suggested = Math.round((input.currentPriceCents + input.compMedianCents) / 2);
    reasons.push(`Cached market comps sit near ${formatMoney(input.compMedianCents)}.`);
  } else {
    reasons.push("No cached market comps yet, so the current shelf price stays the starting point.");
  }
  reasons.push(`The shop baseline for this grade is ${formatMoney(baseline)}.`);
  if (baseline > 0 && suggested < baseline) {
    suggested = baseline;
    reasons.push(`The suggestion stays at or above the ${formatMoney(baseline)} shop baseline.`);
  }

  if (input.copies >= 3) {
    suggested = Math.round(suggested * 0.85);
    flag = "OVERSTOCK";
    reasons.push(`${input.copies} copies are on the shelf, so the price eases 15% to move the extra copies.`);
  }

  const underpriced = input.copies === 1 && input.compMedianCents !== null && input.compMedianCents > input.currentPriceCents * 1.35;
  if (underpriced) {
    flag = "UNDERPRICED_GEM";
    suggested = Math.max(suggested, Math.round((input.compMedianCents ?? suggested) * 0.9));
    reasons.push("This is the only copy, and market comps are more than 35% above the shelf price.");
  }

  const floor = priceFloorCents(input.marginFloorCents, input.buybackCostCents);
  if (suggested < floor) {
    suggested = floor;
    flag = flag === "BASELINE" ? "FLOOR" : flag;
    reasons.push(`The price stays at or above the ${formatMoney(floor)} floor.`);
  }

  return {
    suggested_cents: suggested,
    flag,
    rationale: reasons.join(" "),
    underpriced_gem: underpriced,
  };
}

export function reorderScore(openHoldsQty: number, sold30d: number, onHandQty: number): number {
  return openHoldsQty * 3 + sold30d * 1.5 - onHandQty;
}

export function shouldReorder(onHandQty: number, minParQty: number, openHoldsQty: number): boolean {
  return onHandQty <= minParQty || openHoldsQty > onHandQty;
}

export function suggestedOrderQty(targetParQty: number, onHandQty: number, openHoldsQty: number): number {
  return Math.max(1, targetParQty - onHandQty + openHoldsQty);
}

export function reorderRationale(input: {
  title: string;
  onHandQty: number;
  minParQty: number;
  openHoldsQty: number;
  sold30d: number;
  suggestedOrderQty: number;
}): string {
  if (input.openHoldsQty > input.onHandQty) {
    return `${input.title} has ${input.openHoldsQty} open holds and only ${input.onHandQty} on hand. Order ${input.suggestedOrderQty}.`;
  }
  return `${input.title} is at ${input.onHandQty}, at or below the shelf minimum of ${input.minParQty}. ${input.sold30d} sold in the last 30 days. Order ${input.suggestedOrderQty}.`;
}

export function ingramDraftPoCsv(rows: Array<{
  isbn: string | null;
  qty: number;
  title: string;
  vendor: string;
  estUnitCostCents: number | null;
}>): string {
  return toCsv(
    ["ISBN", "Qty", "Title", "Vendor", "Est_Unit_Cost"],
    rows.map((row) => [
      row.isbn ?? "",
      row.qty,
      row.title,
      row.vendor,
      row.estUnitCostCents === null ? "" : (row.estUnitCostCents / 100).toFixed(2),
    ]),
  );
}

export function markdownPriceCents(currentCents: number, agingDays: MarkdownBucket, floorCents: number): number {
  const reduced = Math.round(currentCents * (1 - MARKDOWN_BPS[agingDays] / 10000));
  return Math.max(floorCents, reduced);
}

export function clearanceShelfTagsHtml(input: {
  storeName: string;
  agingDays: number;
  items: Array<{ title: string; sku: string; before_cents: number; after_cents: number }>;
}): string {
  const cards = input.items.map((item) => `
    <article class="clearance-tag">
      <p class="eyebrow">Clearance · ${input.agingDays} days</p>
      <h2>${escapeHtml(item.title)}</h2>
      <p>${escapeHtml(item.sku)}</p>
      <p><s>${formatMoney(item.before_cents)}</s> <strong>${formatMoney(item.after_cents)}</strong></p>
    </article>`).join("");
  return `<section class="clearance-sheet-inner">
    <h1>${escapeHtml(input.storeName)} clearance tags</h1>
    ${cards || "<p>No clearance tags in this batch.</p>"}
  </section>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type CatalogIntelRow = {
  id: string;
  sku: string;
  isbn_13: string | null;
  title: string;
  item_type: string;
  condition_grade: string | null;
  buyback_category: string | null;
  category: string | null;
  qty_on_hand: number;
  reorder_point: number | null;
  retail_price_cents: number | null;
  cost_cents: number | null;
  created_at: string;
  shelf_bin: string | null;
};

export async function refreshStoreIntelligence(storeId: string, actor: string): Promise<{
  pricing: number;
  reorders: number;
  markdowns: number;
}> {
  return withTransaction(async (query) => {
    const settings = await queryOneLocal<{ margin_floor_cents: number }>(
      query,
      `select coalesce(margin_floor_cents, 800) as margin_floor_cents from store_settings where store_id = $1`,
      [storeId],
    );
    const marginFloor = settings?.margin_floor_cents ?? 800;
    const items = await query<CatalogIntelRow>(
      `select id, sku, isbn_13, title, item_type, condition_grade, buyback_category, category,
              qty_on_hand, reorder_point, retail_price_cents, cost_cents, created_at::text, shelf_bin
         from catalog_items
        where store_id = $1 and archived_at is null and qty_on_hand > 0`,
      [storeId],
    );

    await query(`delete from pricing_recommendations where store_id = $1 and status = 'PENDING'`, [storeId]);
    await query(`delete from reorder_suggestions where store_id = $1 and status = 'OPEN'`, [storeId]);
    await query(`delete from markdown_batches where store_id = $1 and status = 'DRAFT'`, [storeId]);

    let pricing = 0;
    for (const item of items) {
      if (item.item_type !== "book_used" || item.retail_price_cents === null) continue;
      const copies = await copiesOnHand(query, storeId, item);
      const comps = item.isbn_13
        ? await query<{ source: string; price_cents: number | null }>(
          `select source, price_cents from isbn_market_comps
            where store_id = $1 and isbn13 = $2 and price_cents is not null and price_cents > 0`,
          [storeId, item.isbn_13],
        )
        : [];
      const pricedComps = comps.filter((row): row is { source: string; price_cents: number } => Boolean(row.price_cents && row.price_cents > 0));
      const compMedian = medianCents(pricedComps.map((row) => row.price_cents));
      const advice = adviseUsedBookPrice({
        title: item.title,
        currentPriceCents: item.retail_price_cents,
        copies,
        compMedianCents: compMedian,
        buybackCostCents: item.cost_cents ?? 0,
        marginFloorCents: marginFloor,
        grade: item.condition_grade,
        category: item.buyback_category || item.category,
      });
      const floor = priceFloorCents(marginFloor, item.cost_cents ?? 0);
      const model = await suggestPriceWithModel(storeId, {
        title: item.title,
        condition: item.condition_grade,
        currentPriceCents: item.retail_price_cents,
        copies,
        comps: pricedComps,
        floorCents: floor,
      });
      const suggested = model?.suggested_cents ?? advice.suggested_cents;
      const source = model ? "ai" : "rule-based";
      const rationale = model
        ? `AI suggestion. ${model.rationale}`
        : `Rule-based suggestion. ${advice.rationale}`;
      if (suggested === item.retail_price_cents && advice.flag === "BASELINE" && !model) continue;
      await query(
        `insert into pricing_recommendations (
          store_id, catalog_item_id, current_price_cents, suggested_cents, margin_floor_cents, buyback_cost_cents,
          comp_median_cents, copies_on_hand, flag, rationale, status, advice_source
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING',$11)`,
        [
          storeId,
          item.id,
          item.retail_price_cents,
          suggested,
          marginFloor,
          item.cost_cents ?? 0,
          compMedian,
          copies,
          advice.flag,
          rationale,
          source,
        ],
      );
      pricing += 1;
    }

    let reorders = 0;
    for (const item of items) {
      if (item.item_type === "coffee_beverage" || item.item_type === "supply_back_of_house") continue;
      const minPar = item.reorder_point ?? 1;
      const targetPar = Math.max(minPar + 1, minPar * 2);
      const rule = await queryOneLocal<{ id: string }>(
        query,
        `insert into reorder_rules (store_id, catalog_item_id, min_par_qty, target_par_qty, status)
         values ($1,$2,$3,$4,'ACTIVE')
         on conflict (store_id, catalog_item_id) do update
           set min_par_qty = excluded.min_par_qty, target_par_qty = excluded.target_par_qty, updated_at = now()
         returning id`,
        [storeId, item.id, minPar, targetPar],
      );
      const holds = await openHolds(query, storeId, item);
      const sold = await soldLast30Days(query, storeId, item.id);
      if (!shouldReorder(item.qty_on_hand, minPar, holds)) continue;
      const qty = suggestedOrderQty(targetPar, item.qty_on_hand, holds);
      const score = reorderScore(holds, sold, item.qty_on_hand);
      await query(
        `insert into reorder_suggestions (
          store_id, catalog_item_id, rule_id, isbn_13, title, vendor_name, est_unit_cost_cents,
          on_hand_qty, open_holds_qty, sold_30d, reorder_score, min_par_qty, target_par_qty,
          suggested_order_qty, rationale, status
        ) values ($1,$2,$3,$4,$5,'Ingram Content Group',$6,$7,$8,$9,$10,$11,$12,$13,$14,'OPEN')`,
        [
          storeId,
          item.id,
          rule?.id ?? null,
          item.isbn_13,
          item.title,
          item.cost_cents,
          item.qty_on_hand,
          holds,
          sold,
          score,
          minPar,
          targetPar,
          qty,
          reorderRationale({
            title: item.title,
            onHandQty: item.qty_on_hand,
            minParQty: minPar,
            openHoldsQty: holds,
            sold30d: sold,
            suggestedOrderQty: qty,
          }),
        ],
      );
      reorders += 1;
    }

    let markdowns = 0;
    for (const bucket of MARKDOWN_BUCKETS) {
      const aged: Array<{
        catalog_item_id: string;
        sku: string;
        title: string;
        before_cents: number;
        after_cents: number;
        cost_cents: number;
      }> = [];
      for (const item of items) {
        if (item.retail_price_cents === null) continue;
        const age = await unsoldDays(query, storeId, item);
        if (age < bucket) continue;
        const floor = priceFloorCents(marginFloor, item.cost_cents ?? 0);
        const after = markdownPriceCents(item.retail_price_cents, bucket, floor);
        if (after >= item.retail_price_cents) continue;
        aged.push({
          catalog_item_id: item.id,
          sku: item.sku,
          title: item.title,
          before_cents: item.retail_price_cents,
          after_cents: after,
          cost_cents: item.cost_cents ?? 0,
        });
      }
      if (aged.length === 0) continue;
      const beforeMargin = aged.reduce((sum, row) => sum + (row.before_cents - row.cost_cents), 0);
      const afterMargin = aged.reduce((sum, row) => sum + (row.after_cents - row.cost_cents), 0);
      const store = await queryOneLocal<{ display_name: string }>(query, `select display_name from stores where id = $1`, [storeId]);
      await query(
        `insert into markdown_batches (
          store_id, aging_days, status, item_count, snapshot, preview, shelf_tags_html, created_by
        ) values ($1,$2,'DRAFT',$3,$4::jsonb,$5::jsonb,$6,$7)`,
        [
          storeId,
          bucket,
          aged.length,
          JSON.stringify(aged.map((row) => ({ catalog_item_id: row.catalog_item_id, retail_price_cents: row.before_cents }))),
          JSON.stringify({
            before_margin_cents: beforeMargin,
            after_margin_cents: afterMargin,
            items: aged,
          }),
          clearanceShelfTagsHtml({ storeName: store?.display_name || "Store", agingDays: bucket, items: aged }),
          actor,
        ],
      );
      markdowns += 1;
    }

    await query(
      `insert into sync_log (store_id, kind, status, detail) values ($1,'intelligence_refresh','ok',$2)`,
      [storeId, `pricing ${pricing}, reorders ${reorders}, markdowns ${markdowns}`],
    );
    return { pricing, reorders, markdowns };
  });
}

export async function applyPricingDecision(input: {
  storeId: string;
  recommendationId: string;
  actor: string;
  status: "ACCEPTED" | "OVERRIDDEN" | "DISMISSED";
  overrideCents?: number | null;
}): Promise<{ ok: true; price_cents: number | null } | { error: string; status: number }> {
  return withTransaction(async (query) => {
    const row = await queryOneLocal<{
      id: string;
      catalog_item_id: string;
      suggested_cents: number;
      margin_floor_cents: number;
      buyback_cost_cents: number;
      status: string;
    }>(
      query,
      `select id, catalog_item_id, suggested_cents, margin_floor_cents, buyback_cost_cents, status
         from pricing_recommendations
        where store_id = $1 and id = $2
        for update`,
      [input.storeId, input.recommendationId],
    );
    if (!row || row.status !== "PENDING") return { error: "That pricing recommendation is no longer waiting for review.", status: 404 };
    if (input.status === "DISMISSED") {
      await query(
        `update pricing_recommendations
            set status = 'DISMISSED', reviewed_by = $3, reviewed_at = now(), updated_at = now()
          where store_id = $1 and id = $2`,
        [input.storeId, input.recommendationId, input.actor],
      );
      return { ok: true as const, price_cents: null };
    }
    const nextPrice = input.status === "OVERRIDDEN" ? input.overrideCents : row.suggested_cents;
    if (nextPrice === null || nextPrice === undefined || !Number.isFinite(nextPrice) || nextPrice < 0) {
      return { error: "Enter the shelf price to keep.", status: 400 };
    }
    const floor = priceFloorCents(row.margin_floor_cents, row.buyback_cost_cents);
    if (nextPrice < floor) {
      return { error: `Keep the shelf price at or above ${formatMoney(floor)}.`, status: 400 };
    }
    await query(
      `update catalog_items set retail_price_cents = $3, updated_at = now()
        where store_id = $1 and id = $2`,
      [input.storeId, row.catalog_item_id, nextPrice],
    );
    await query(
      `update pricing_recommendations
          set status = $3, override_cents = $4, reviewed_by = $5, reviewed_at = now(), updated_at = now()
        where store_id = $1 and id = $2`,
      [input.storeId, input.recommendationId, input.status, input.status === "OVERRIDDEN" ? nextPrice : null, input.actor],
    );
    await query(
      `insert into sync_log (store_id, kind, status, detail) values ($1,'pricing_recommendation',$2,$3)`,
      [input.storeId, input.status.toLowerCase(), `${row.catalog_item_id} -> ${nextPrice}`],
    );
    return { ok: true as const, price_cents: nextPrice };
  });
}

export async function applyMarkdownBatch(storeId: string, batchId: string, actor: string): Promise<{ ok: true } | { error: string; status: number }> {
  return withTransaction(async (query) => {
    const batch = await queryOneLocal<{ id: string; status: string; preview: { items?: Array<{ catalog_item_id: string; after_cents: number }> } | string }>(
      query,
      `select id, status, preview from markdown_batches where store_id = $1 and id = $2 for update`,
      [storeId, batchId],
    );
    if (!batch || batch.status !== "DRAFT") return { error: "That markdown batch is not a draft.", status: 404 };
    const preview = typeof batch.preview === "string" ? JSON.parse(batch.preview) as { items?: Array<{ catalog_item_id: string; after_cents: number }> } : batch.preview;
    const settings = await queryOneLocal<{ margin_floor_cents: number }>(
      query,
      `select coalesce(margin_floor_cents, 800) as margin_floor_cents from store_settings where store_id = $1`,
      [storeId],
    );
    const marginFloor = settings?.margin_floor_cents ?? 800;
    const snapshot: Array<{ catalog_item_id: string; retail_price_cents: number }> = [];
    for (const item of preview.items ?? []) {
      const current = await queryOneLocal<{ retail_price_cents: number | null; cost_cents: number | null }>(
        query,
        `select retail_price_cents, cost_cents from catalog_items where store_id = $1 and id = $2 for update`,
        [storeId, item.catalog_item_id],
      );
      if (!current || current.retail_price_cents === null) continue;
      snapshot.push({ catalog_item_id: item.catalog_item_id, retail_price_cents: current.retail_price_cents });
      const floor = priceFloorCents(marginFloor, current.cost_cents ?? 0);
      const nextPrice = Math.max(floor, item.after_cents);
      await query(
        `update catalog_items set retail_price_cents = $3, updated_at = now() where store_id = $1 and id = $2`,
        [storeId, item.catalog_item_id, nextPrice],
      );
    }
    await query(
      `update markdown_batches
          set status = 'APPLIED', snapshot = $3::jsonb, applied_by = $4, applied_at = now(), updated_at = now()
        where store_id = $1 and id = $2`,
      [storeId, batchId, JSON.stringify(snapshot), actor],
    );
    await query(
      `insert into sync_log (store_id, kind, status, detail) values ($1,'markdown_batch','applied',$2)`,
      [storeId, batchId],
    );
    return { ok: true as const };
  });
}

export async function revertMarkdownBatch(storeId: string, batchId: string, actor: string): Promise<{ ok: true } | { error: string; status: number }> {
  return withTransaction(async (query) => {
    const batch = await queryOneLocal<{ id: string; status: string; snapshot: Array<{ catalog_item_id: string; retail_price_cents: number }> | string }>(
      query,
      `select id, status, snapshot from markdown_batches where store_id = $1 and id = $2 for update`,
      [storeId, batchId],
    );
    if (!batch || batch.status !== "APPLIED") return { error: "Only an applied markdown batch can be restored.", status: 404 };
    const snapshot = typeof batch.snapshot === "string"
      ? JSON.parse(batch.snapshot) as Array<{ catalog_item_id: string; retail_price_cents: number }>
      : batch.snapshot;
    for (const item of snapshot ?? []) {
      await query(
        `update catalog_items set retail_price_cents = $3, updated_at = now() where store_id = $1 and id = $2`,
        [storeId, item.catalog_item_id, item.retail_price_cents],
      );
    }
    await query(
      `update markdown_batches
          set status = 'REVERTED', reverted_by = $3, reverted_at = now(), updated_at = now()
        where store_id = $1 and id = $2`,
      [storeId, batchId, actor],
    );
    await query(
      `insert into sync_log (store_id, kind, status, detail) values ($1,'markdown_batch','reverted',$2)`,
      [storeId, batchId],
    );
    return { ok: true as const };
  });
}

export async function listPricingRecommendations(storeId: string) {
  return sql(
    `select r.id, r.catalog_item_id, r.current_price_cents, r.suggested_cents, r.margin_floor_cents,
            r.comp_median_cents, r.copies_on_hand, r.flag, r.rationale, r.status, r.created_at::text,
            c.title, c.sku, c.isbn_13, c.shelf_bin
       from pricing_recommendations r
       join catalog_items c on c.store_id = r.store_id and c.id = r.catalog_item_id
      where r.store_id = $1 and r.status = 'PENDING'
      order by r.created_at desc`,
    [storeId],
  );
}

export async function listReorderSuggestions(storeId: string) {
  return sql(
    `select s.id, s.catalog_item_id, s.isbn_13, s.title, s.vendor_name, s.est_unit_cost_cents,
            s.on_hand_qty, s.open_holds_qty, s.sold_30d, s.reorder_score, s.suggested_order_qty,
            s.rationale, s.status, c.sku, c.shelf_bin
       from reorder_suggestions s
       join catalog_items c on c.store_id = s.store_id and c.id = s.catalog_item_id
      where s.store_id = $1 and s.status = 'OPEN'
      order by s.reorder_score desc, s.title`,
    [storeId],
  );
}

function parseJsonValue<T>(value: T | string | null | undefined, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value;
}

export async function listMarkdownBatches(storeId: string) {
  const rows = await sql<{
    id: string;
    aging_days: number;
    status: string;
    item_count: number;
    snapshot: unknown;
    preview: unknown;
    shelf_tags_html: string | null;
    created_at: string;
    applied_at: string | null;
    reverted_at: string | null;
  }>(
    `select id, aging_days, status, item_count, snapshot, preview, shelf_tags_html, created_at::text, applied_at::text, reverted_at::text
       from markdown_batches
      where store_id = $1
      order by created_at desc
      limit 20`,
    [storeId],
  );
  return rows.map((row) => ({
    ...row,
    snapshot: parseJsonValue(row.snapshot, []),
    preview: parseJsonValue(row.preview, {}),
  }));
}

export async function exportOpenReorderCsv(storeId: string): Promise<string> {
  const rows = await sql<{
    isbn_13: string | null;
    suggested_order_qty: number;
    title: string;
    vendor_name: string;
    est_unit_cost_cents: number | null;
  }>(
    `select isbn_13, suggested_order_qty, title, vendor_name, est_unit_cost_cents
       from reorder_suggestions
      where store_id = $1 and status = 'OPEN'
      order by reorder_score desc, title`,
    [storeId],
  );
  return ingramDraftPoCsv(rows.map((row) => ({
    isbn: row.isbn_13,
    qty: row.suggested_order_qty,
    title: row.title,
    vendor: row.vendor_name,
    estUnitCostCents: row.est_unit_cost_cents,
  })));
}

async function queryOneLocal<T>(query: SqlQuery, text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

async function copiesOnHand(query: SqlQuery, storeId: string, item: CatalogIntelRow): Promise<number> {
  const row = await queryOneLocal<{ n: string }>(
    query,
    `select coalesce(sum(qty_on_hand),0)::text as n from catalog_items
      where store_id = $1 and archived_at is null and qty_on_hand > 0
        and (($2::text is not null and isbn_13 = $2) or lower(title) = lower($3))`,
    [storeId, item.isbn_13, item.title],
  );
  return Number(row?.n ?? item.qty_on_hand);
}

async function openHolds(query: SqlQuery, storeId: string, item: CatalogIntelRow): Promise<number> {
  const row = await queryOneLocal<{ n: string }>(
    query,
    `select count(*)::text as n from customer_wishlists
      where store_id = $1 and is_sample = false
        and status in ('NEW_REQUEST','QUEUED_FOR_WEEKLY_ORDER','ORDERED','ARRIVED_HOLD_SHELF','NOTIFIED')
        and (matched_catalog_item_id = $2 or ($3::text is not null and isbn_13 = $3))`,
    [storeId, item.id, item.isbn_13],
  );
  return Number(row?.n ?? 0);
}

async function soldLast30Days(query: SqlQuery, storeId: string, itemId: string): Promise<number> {
  const row = await queryOneLocal<{ n: string }>(
    query,
    `select coalesce(sum(-qty_delta),0)::text as n from inventory_ledger
      where store_id = $1 and catalog_item_id = $2 and qty_delta < 0
        and occurred_at >= now() - interval '30 days'
        and reason in ('SALE','SQUARE_SALE','SQUARE_WEBHOOK_SYNC','POS_SALE')`,
    [storeId, itemId],
  );
  return Number(row?.n ?? 0);
}

async function unsoldDays(query: SqlQuery, storeId: string, item: CatalogIntelRow): Promise<number> {
  const row = await queryOneLocal<{ days: string }>(
    query,
    `select floor(extract(epoch from (now() - coalesce(
        (select max(occurred_at) from inventory_ledger
          where store_id = $1 and catalog_item_id = $2 and qty_delta < 0
            and reason in ('SALE','SQUARE_SALE','SQUARE_WEBHOOK_SYNC','POS_SALE')),
        $3::timestamptz
      ))) / 86400)::text as days`,
    [storeId, item.id, item.created_at],
  );
  return Number(row?.days ?? 0);
}

export { csvEscape, sqlOne };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
