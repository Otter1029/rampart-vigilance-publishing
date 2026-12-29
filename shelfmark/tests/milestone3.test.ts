// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { normalizeFloorScan, withinCooldown } from "../src/lib/floor-scan";
import { ScanDispatcher } from "../src/lib/device-adapters/scan-dispatcher";
import { payloadHash } from "../src/lib/api-v1";
import { corsOriginAllowed } from "../src/lib/api-cors";
import { buildDryRun, trackInventoryFor } from "../src/lib/square-sync";
import { lowStockNudge, onlineEligibleNudge, redeemCapNudge, tradeInFallbackNudge } from "../src/lib/nudges";
import { nextShelfCode } from "../src/lib/shelf-codes";
import { hashRefreshToken, issueTokenPair, rotateRefreshToken } from "../src/lib/api-auth";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { reconcileInventoryCount } from "../src/lib/square-recon";

const execFileAsync = promisify(execFile);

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
  ]) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

describe("milestone 3 floor scans", () => {
  it("strips Bookland price add-ons and keeps ISBN-10 conversion", () => {
    expect(normalizeFloorScan("978030680942251234").normalized_isbn13).toBe("9780306809422");
    expect(normalizeFloorScan("9780306809422").code_type).toBe("ISBN_13");
    expect(normalizeFloorScan("0-306-80942-7").normalized_isbn13).toBe("9780306809422");
    expect(normalizeFloorScan("51234").rejected).toBe(true);
    expect(normalizeFloorScan("UNBARCODED").code_type).toBe("UNBARCODED");
  });

  it("suppresses the same barcode inside the 800ms cooldown", () => {
    expect(withinCooldown(1000, 1500)).toBe(true);
    expect(withinCooldown(1000, 1800)).toBe(false);
    const dispatcher = new ScanDispatcher(800);
    const first = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-30T16:00:00Z" }, 1000);
    const second = dispatcher.accept({ raw_barcode: "9780306809422", source: "hid_wedge", captured_at: "2026-12-30T16:00:00Z" }, 1400);
    expect(first?.normalized_isbn13).toBe("9780306809422");
    expect(second).toBeNull();
  });

  it("holds a camera barcode until it leaves the frame, then allows the next copy", () => {
    const dispatcher = new ScanDispatcher(800);
    const first = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-30T16:00:00Z" }, 1000);
    const held = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-30T16:00:01Z" }, 1800);
    dispatcher.cameraMiss(2000);
    expect(dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-30T16:00:02Z" }, 2200)).toBeNull();
    dispatcher.cameraMiss(3700);
    const nextCopy = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-30T16:00:04Z" }, 3800);
    expect(first?.normalized_isbn13).toBe("9780306809422");
    expect(held).toBeNull();
    expect(nextCopy?.normalized_isbn13).toBe("9780306809422");
  });

  it("advances SEC-BAY-TIER shelf codes", () => {
    expect(nextShelfCode("TEX-01-A")).toBe("TEX-01-B");
  });
});

describe("milestone 3 Square wizard", () => {
  it("excludes samples, leaves drinks untracked, and starts with no mapped tax", () => {
    const preview = buildDryRun({
      storeId: "11111111-1111-4111-8111-111111111111",
      environment: "SANDBOX",
      locationId: null,
      taxMapped: { book_tax: false, food_beverage_tax: false, exempt: false },
      items: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          title: "Sample · Lone Star",
          sku: "TPP-USD-202612-0001",
          isbn_13: "9780306809422",
          upc: null,
          retail_price_cents: 800,
          qty_on_hand: 1,
          item_type: "book_used",
          is_sample: true,
          track_inventory_in_square: true,
          square_item_id: null,
          square_variation_id: null,
          square_catalog_version: null,
          updated_at: "2026-12-23T00:00:00Z",
        },
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          title: "House drip coffee",
          sku: "COF-HOUSE-12",
          isbn_13: null,
          upc: null,
          retail_price_cents: 350,
          qty_on_hand: 0,
          item_type: "coffee_beverage",
          is_sample: false,
          track_inventory_in_square: true,
          square_item_id: null,
          square_variation_id: null,
          square_catalog_version: null,
          updated_at: "2026-12-23T00:00:00Z",
        },
      ],
    });
    expect(preview.excluded_sample_count).toBe(1);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0]?.track_inventory).toBe(false);
    expect(preview.rows[0]?.warnings).toContain("TAX_UNMAPPED");
    expect(trackInventoryFor({ item_type: "coffee_beverage", track_inventory_in_square: true })).toBe(false);
    expect(preview.environment).toBe("SANDBOX");
  });

  it("creates the M3 tables and keeps the flagship locks", async () => {
    const db = await migratedDb();
    const tables = await db.query<{ tablename: string }>(
      `select tablename from pg_tables where schemaname = 'public' and tablename = any($1)`,
      [["floor_scan_events", "square_tax_mappings", "square_sync_runs", "square_reconciliation_queue", "auth_refresh_tokens", "api_idempotency_keys"]],
    );
    expect(tables.rows).toHaveLength(6);
    const store = await db.query<{ public_email: string; address: string; coffee_bar_live: boolean }>(
      `select public_email, address, coffee_bar_live from stores where slug = 'the-printed-page-ingram'`,
    );
    expect(store.rows[0]?.public_email).toBe("info@theprintedpage-ingram.com");
    expect(store.rows[0]?.address).toBe("610 Highway 39, Unit B, Ingram, TX 78025");
    expect(store.rows[0]?.coffee_bar_live).toBe(false);
    const taxes = await db.query(`select id from square_tax_mappings`);
    expect(taxes.rows).toHaveLength(0);
    const policies = await db.query<{ tablename: string }>(
      `select tablename from pg_policies
        where schemaname = 'public'
          and tablename = any($1)`,
      [[
        "floor_scan_events",
        "square_tax_mappings",
        "square_dry_runs",
        "square_sync_runs",
        "square_reconciliation_queue",
        "auth_refresh_tokens",
        "api_idempotency_keys",
        "user_onboarding_state",
        "account_deletion_requests",
        "app_runtime_secrets",
      ]],
    );
    expect(new Set(policies.rows.map((row) => row.tablename)).size).toBe(10);
    const recon = await db.query<{ qual: string | null }>(
      `select qual from pg_policies
        where tablename = 'square_reconciliation_queue' and policyname = 'square_reconciliation_queue_tenant'`,
    );
    expect(recon.rows[0]?.qual ?? "").toContain("store_id IS NOT NULL");
  });

  it("cold-starts concurrent seedIfEmpty calls with exactly one COF-DRIP-12 row", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cypressbound-cold-"));
    try {
      const { stdout, stderr } = await execFileAsync(
        "node",
        ["./node_modules/vite-node/vite-node.mjs", "tests/cold-start-seed.ts"],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: "production",
            DATABASE_URL: "",
            CURSOR_APP_ID: "",
            VERCEL: "",
            CYPRESSBOUND_PGLITE_DIR: dir,
            CYPRESSBOUND_SECRETS_KEY: "11".repeat(32),
          },
          timeout: 30000,
        },
      );
      expect(stderr).not.toMatch(/duplicate key|catalog_items_store_id_sku_key/i);
      expect(stdout).toContain("cold-start-ok");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30000);
});

describe("milestone 3 nudges and mobile API", () => {
  it("fires the four deterministic nudges and stays quiet for samples", () => {
    expect(onlineEligibleNudge({
      id: "1",
      qty_on_hand: 1,
      retail_price_cents: 2000,
      online_eligible: false,
      condition_grade: "VG",
      is_sample: false,
    })?.title).toContain("$8.00");
    expect(onlineEligibleNudge({
      id: "2",
      qty_on_hand: 1,
      retail_price_cents: 2000,
      online_eligible: false,
      condition_grade: "VG",
      is_sample: true,
    })).toBeNull();
    expect(lowStockNudge({ id: "3", title: "Water", qty_on_hand: 1, reorder_point: 6, is_sample: false })?.kind).toBe("LOW_STOCK");
    expect(tradeInFallbackNudge(true)?.title).toBe("List price not found");
    expect(tradeInFallbackNudge(true)?.detail).toContain("not a real price");
    expect(redeemCapNudge(1200, 500)?.title).toBe("Max $5.00");
    expect(redeemCapNudge(400, 500)).toBeNull();
  });

  it("allows Capacitor origins and rejects unknown origins", () => {
    expect(corsOriginAllowed("capacitor://localhost")).toBe(true);
    expect(corsOriginAllowed("https://localhost")).toBe(true);
    expect(corsOriginAllowed("https://evil.example")).toBe(false);
    expect(payloadHash({ b: 1, a: 2 })).toBe(payloadHash({ a: 2, b: 1 }));
    expect(hashRefreshToken("abc")).toHaveLength(64);
  });

  it("rotates refresh tokens and revokes the family on reuse", async () => {
    await ensureStoreReady();
    const pair = await issueTokenPair({ userSub: "user:dev", platform: "web" });
    const rotated = await rotateRefreshToken(pair.refresh_token);
    expect(rotated.ok).toBe(true);
    const reused = await rotateRefreshToken(pair.refresh_token);
    expect(reused.ok).toBe(false);
    if (rotated.ok) {
      const afterReuse = await rotateRefreshToken(rotated.refresh_token);
      expect(afterReuse.ok).toBe(false);
    }
  });

  it("queues count drift and delist without overwriting stock", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    expect(store?.id).toBeTruthy();
    const item = await sqlOne<{ id: string; qty_on_hand: number }>(
      `insert into catalog_items (
        store_id, item_type, sku, title, condition_grade, qty_on_hand, retail_price_cents,
        online_eligible, online_channels, online_status, estimated_online_net_cents, square_variation_id, is_sample
      ) values ($1,'book_used',$2,'Recon copy','VG',2,1800,true,ARRAY['AMZ'],'LISTED_LIVE',1080,$3,false)
      returning id, qty_on_hand`,
      [store!.id, `RECON-${Date.now()}`, `var-${Date.now()}`],
    );
    const variation = await sqlOne<{ square_variation_id: string }>(`select square_variation_id from catalog_items where id = $1`, [item!.id]);
    await reconcileInventoryCount({
      storeId: store!.id,
      locationId: "LOC-TEST",
      variationId: variation!.square_variation_id,
      quantity: 0,
      state: "IN_STOCK",
      referenceId: null,
      eventId: `evt-${Date.now()}`,
    });
    const after = await sqlOne<{ qty_on_hand: number; online_status: string }>(`select qty_on_hand, online_status from catalog_items where id = $1`, [item!.id]);
    expect(after?.qty_on_hand).toBe(2);
    expect(after?.online_status).toBe("DELIST_REQUIRED");
    const reasons = await sql<{ reason: string; priority: string }>(
      `select reason, priority from square_reconciliation_queue where catalog_item_id = $1 and status = 'OPEN'`,
      [item!.id],
    );
    expect(reasons.some((row) => row.reason === "COUNT_DRIFT")).toBe(true);
    expect(reasons.some((row) => row.reason === "DELIST_REQUIRED" && row.priority === "HIGH")).toBe(true);
    await reconcileInventoryCount({
      storeId: null,
      locationId: "UNMAPPED-LOC",
      variationId: "var-missing",
      quantity: 1,
      state: "IN_STOCK",
      referenceId: null,
      eventId: `evt-unmapped-${Date.now()}`,
    });
    const dead = await sqlOne<{ reason: string }>(
      `select reason from square_reconciliation_queue where store_id is null and reason = 'UNMAPPED_LOCATION' order by detected_at desc limit 1`,
    );
    expect(dead?.reason).toBe("UNMAPPED_LOCATION");
  });

  it("keeps widget embed reads from widening allowed origins", async () => {
    const route = await readFile("src/app/api/widget-embed/route.ts", "utf8");
    expect(route).not.toContain("rememberAllowedOrigin");
    expect(route).not.toMatch(/update\s+store_public_keys/i);
  });

  it("keeps browser dialogs out of the app source", async () => {
    const files = await readdir("src", { recursive: true });
    const hits: string[] = [];
    for (const file of files) {
      if (!/\.(ts|tsx|js|jsx)$/.test(file)) continue;
      const text = await readFile(`src/${file}`, "utf8");
      if (/window\.(alert|confirm|prompt)\s*\(/.test(text)) hits.push(file);
    }
    expect(hits).toEqual([]);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
