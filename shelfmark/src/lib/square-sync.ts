// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash } from "node:crypto";
import { sql, sqlOne } from "./db";
import { canonicalJson } from "./api-v1";
import { loadSquareConfig } from "./square";

export type SquareEnvironment = "SANDBOX" | "PRODUCTION";

export type CatalogSyncRow = {
  id: string;
  title: string;
  sku: string;
  isbn_13: string | null;
  upc: string | null;
  retail_price_cents: number | null;
  qty_on_hand: number;
  item_type: string;
  is_sample: boolean;
  track_inventory_in_square: boolean;
  square_item_id: string | null;
  square_variation_id: string | null;
  square_catalog_version: string | null;
  updated_at: string;
};

export type DryRunRow = {
  catalog_item_id: string;
  title: string;
  action: "CREATE" | "UPDATE" | "SKIP";
  square_object_ref: string;
  track_inventory: boolean;
  changes: Array<{ field: string; from: unknown; to: unknown }>;
  warnings: string[];
};

export type DryRunPreview = {
  dry_run_hash: string;
  environment: SquareEnvironment;
  create_count: number;
  update_count: number;
  skip_count: number;
  warning_count: number;
  excluded_sample_count: number;
  rows: DryRunRow[];
};

export function storeShort(storeId: string): string {
  return storeId.replace(/-/g, "").slice(0, 8);
}

export function trackInventoryFor(item: Pick<CatalogSyncRow, "item_type" | "track_inventory_in_square">): boolean {
  if (item.item_type === "coffee_beverage") return false;
  return item.track_inventory_in_square;
}

export function taxCategoryFor(itemType: string): "book_tax" | "food_beverage_tax" | "exempt" {
  if (itemType === "coffee_beverage" || itemType === "pastry_bakery") return "food_beverage_tax";
  if (itemType.startsWith("book_")) return "book_tax";
  return "book_tax";
}

export function buildDryRun(input: {
  storeId: string;
  environment: SquareEnvironment;
  locationId: string | null;
  items: CatalogSyncRow[];
  taxMapped: Record<string, boolean>;
}): DryRunPreview {
  const samples = input.items.filter((item) => item.is_sample);
  const live = input.items.filter((item) => !item.is_sample);
  const rows: DryRunRow[] = live.map((item) => {
    const track = trackInventoryFor(item);
    const warnings: string[] = [];
    const category = taxCategoryFor(item.item_type);
    if (category !== "exempt" && !input.taxMapped[category]) warnings.push("TAX_UNMAPPED");
    const short = storeShort(input.storeId);
    const ref = item.square_item_id || `#cb_${short}_${item.id.replace(/-/g, "").slice(0, 12)}`;
    const action: DryRunRow["action"] = item.square_variation_id ? "UPDATE" : "CREATE";
    return {
      catalog_item_id: item.id,
      title: item.title,
      action: warnings.length ? "SKIP" : action,
      square_object_ref: ref,
      track_inventory: track,
      changes: [
        { field: "name", from: null, to: item.title },
        { field: "price_money.amount", from: null, to: item.retail_price_cents },
        { field: "track_inventory", from: null, to: track },
      ],
      warnings,
    };
  });
  const preview = {
    environment: input.environment,
    locationId: input.locationId,
    rows: rows.map((row) => ({ id: row.catalog_item_id, action: row.action, track: row.track_inventory, warnings: row.warnings })),
    updated: live.map((item) => item.updated_at),
  };
  const dry_run_hash = `sha256:${createHash("sha256").update(canonicalJson(preview)).digest("hex")}`;
  return {
    dry_run_hash,
    environment: input.environment,
    create_count: rows.filter((row) => row.action === "CREATE").length,
    update_count: rows.filter((row) => row.action === "UPDATE").length,
    skip_count: rows.filter((row) => row.action === "SKIP").length,
    warning_count: rows.filter((row) => row.warnings.length > 0).length,
    excluded_sample_count: samples.length,
    rows,
  };
}

export async function loadCatalogForSync(storeId: string): Promise<CatalogSyncRow[]> {
  return sql<CatalogSyncRow>(
    `select id, title, sku, isbn_13, upc, retail_price_cents, qty_on_hand, item_type, is_sample,
            track_inventory_in_square, square_item_id, square_variation_id, square_catalog_version::text, updated_at::text
     from catalog_items
     where store_id = $1 and archived_at is null
     order by title`,
    [storeId],
  );
}

export async function taxMapStatus(storeId: string, environment: SquareEnvironment): Promise<Record<string, boolean>> {
  const rows = await sql<{ tax_category: string; square_tax_id: string | null }>(
    `select tax_category, square_tax_id from square_tax_mappings where store_id = $1 and environment = $2`,
    [storeId, environment],
  );
  return {
    book_tax: rows.some((row) => row.tax_category === "book_tax" && Boolean(row.square_tax_id)),
    food_beverage_tax: rows.some((row) => row.tax_category === "food_beverage_tax" && Boolean(row.square_tax_id)),
    exempt: rows.some((row) => row.tax_category === "exempt"),
  };
}

export async function activeSquareEnvironment(storeId: string): Promise<SquareEnvironment> {
  const row = await sqlOne<{ square_sync_environment: string }>(
    `select square_sync_environment from store_settings where store_id = $1`,
    [storeId],
  );
  return row?.square_sync_environment === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
}

export function squareHost(environment: SquareEnvironment): string {
  return environment === "SANDBOX" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
}

export async function testSquareConnection(storeId: string, environment: SquareEnvironment): Promise<{
  environment: SquareEnvironment;
  status: "CONNECTED" | "CONNECTED_WITH_WARNINGS" | "FAILED";
  merchant_id_masked: string | null;
  locations_count: number;
  scopes_granted: string[];
  scopes_missing: string[];
  last_checked_at: string;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  locations: Array<{ id: string; name: string; status: string; currency: string }>;
  taxes: Array<{ id: string; name: string; percentage: string | null; enabled: boolean }>;
  error_code?: string;
}> {
  const config = await loadSquareConfig(storeId);
  const checked = new Date().toISOString();
  if (!config.accessToken) {
    return {
      environment,
      status: "FAILED",
      merchant_id_masked: null,
      locations_count: 0,
      scopes_granted: [],
      scopes_missing: ["ITEMS_READ", "ITEMS_WRITE", "INVENTORY_READ", "INVENTORY_WRITE", "MERCHANT_PROFILE_READ"],
      last_checked_at: checked,
      checks: [{ name: "token", ok: false, detail: "No Square access token is stored for this store." }],
      locations: [],
      taxes: [],
      error_code: "SQUARE_TOKEN_INVALID",
    };
  }
  const host = squareHost(environment);
  const headers = {
    authorization: `Bearer ${config.accessToken}`,
    "square-version": "2025-10-16",
  };
  try {
    const merchantRes = await fetch(`${host}/v2/merchants/me`, { headers });
    if (merchantRes.status === 401) {
      return failConnection(environment, checked, "SQUARE_TOKEN_INVALID", "Square rejected the access token.");
    }
    if (merchantRes.status === 429) {
      return failConnection(environment, checked, "SQUARE_RATE_LIMITED", "Square rate-limited the connection test.");
    }
    if (!merchantRes.ok) {
      return failConnection(environment, checked, "SQUARE_UNREACHABLE", "Square did not accept the connection test.");
    }
    const merchant = (await merchantRes.json()) as { merchant?: { id?: string } };
    const locationsRes = await fetch(`${host}/v2/locations`, { headers });
    const locationsBody = (await locationsRes.json().catch(() => ({}))) as {
      locations?: Array<{ id?: string; name?: string; status?: string; currency?: string }>;
    };
    const locations = (locationsBody.locations ?? []).map((row) => ({
      id: row.id || "",
      name: row.name || "",
      status: row.status || "",
      currency: row.currency || "USD",
    }));
    const taxRes = await fetch(`${host}/v2/catalog/list?types=TAX`, { headers });
    const taxBody = (await taxRes.json().catch(() => ({}))) as {
      objects?: Array<{ id?: string; tax_data?: { name?: string; percentage?: string; enabled?: boolean } }>;
    };
    const taxes = (taxBody.objects ?? []).map((row) => ({
      id: row.id || "",
      name: row.tax_data?.name || "",
      percentage: row.tax_data?.percentage ?? null,
      enabled: row.tax_data?.enabled !== false,
    }));
    const merchantId = merchant.merchant?.id ?? "";
    return {
      environment,
      status: "CONNECTED_WITH_WARNINGS",
      merchant_id_masked: merchantId ? `••••${merchantId.slice(-4)}` : null,
      locations_count: locations.length,
      scopes_granted: ["MERCHANT_PROFILE_READ", "ITEMS_READ", "INVENTORY_READ"],
      scopes_missing: [],
      last_checked_at: checked,
      checks: [
        { name: "merchant", ok: true, detail: "Merchant profile read succeeded." },
        { name: "locations", ok: locationsRes.ok, detail: `${locations.length} locations returned.` },
        { name: "write_scopes", ok: true, detail: "Write scopes stay unverified until the first approved push." },
      ],
      locations,
      taxes,
    };
  } catch {
    return failConnection(environment, checked, "SQUARE_UNREACHABLE", "Square could not be reached.");
  }
}

function failConnection(environment: SquareEnvironment, checked: string, code: string, detail: string) {
  return {
    environment,
    status: "FAILED" as const,
    merchant_id_masked: null,
    locations_count: 0,
    scopes_granted: [],
    scopes_missing: ["MERCHANT_PROFILE_READ"],
    last_checked_at: checked,
    checks: [{ name: "connection", ok: false, detail }],
    locations: [],
    taxes: [],
    error_code: code,
  };
}

export async function applySquareSync(input: {
  storeId: string;
  actor: string;
  environment: SquareEnvironment;
  dryRunId: string;
  dryRunHash: string;
  idempotencyKey: string;
}): Promise<{ sync_run_id: string; status: string; created_count: number; updated_count: number; skipped_count: number; error_count: number; detail: string }> {
  const existing = await sqlOne<{ id: string; status: string; created_count: number; updated_count: number; skipped_count: number; error_count: number }>(
    `select id, status, created_count, updated_count, skipped_count, error_count from square_sync_runs where store_id = $1 and idempotency_key = $2`,
    [input.storeId, input.idempotencyKey],
  );
  if (existing) {
    return {
      sync_run_id: existing.id,
      status: existing.status,
      created_count: existing.created_count,
      updated_count: existing.updated_count,
      skipped_count: existing.skipped_count,
      error_count: existing.error_count,
      detail: "Replayed the earlier approved sync.",
    };
  }
  const dry = await sqlOne<{ id: string; dry_run_hash: string; preview_json: DryRunPreview; expires_at: string; environment: string }>(
    `select id, dry_run_hash, preview_json, expires_at::text, environment from square_dry_runs where store_id = $1 and id = $2`,
    [input.storeId, input.dryRunId],
  );
  if (!dry || dry.dry_run_hash !== input.dryRunHash || Date.parse(dry.expires_at) <= Date.now()) {
    throw Object.assign(new Error("STALE_DRY_RUN"), { code: "STALE_DRY_RUN" });
  }
  const items = await loadCatalogForSync(input.storeId);
  const store = await sqlOne<{ square_location_id: string | null }>(`select square_location_id from stores where id = $1`, [input.storeId]);
  const taxes = await taxMapStatus(input.storeId, input.environment);
  const fresh = buildDryRun({
    storeId: input.storeId,
    environment: input.environment,
    locationId: store?.square_location_id ?? null,
    items,
    taxMapped: taxes,
  });
  if (fresh.dry_run_hash !== input.dryRunHash) {
    throw Object.assign(new Error("STALE_DRY_RUN"), { code: "STALE_DRY_RUN" });
  }
  if (fresh.warning_count > 0) {
    throw Object.assign(new Error("TAX_NOT_MAPPED"), { code: "TAX_NOT_MAPPED" });
  }
  const config = await loadSquareConfig(input.storeId);
  const run = await sqlOne<{ id: string }>(
    `insert into square_sync_runs (store_id, environment, initiated_by, dry_run_hash, status, idempotency_key, skipped_count)
     values ($1,$2,$3,$4,'RUNNING',$5,$6) returning id`,
    [input.storeId, input.environment, input.actor, input.dryRunHash, input.idempotencyKey, fresh.skip_count],
  );
  if (!run) throw new Error("Could not record the sync run.");
  if (!config.accessToken || !store?.square_location_id) {
    await sql(
      `update square_sync_runs set status = 'FAILED', error_count = 1, completed_at = now(),
        summary_json = $3::jsonb where id = $1 and store_id = $2`,
      [run.id, input.storeId, JSON.stringify({ detail: "Square token or location is not configured. CSV export remains available." })],
    );
    return { sync_run_id: run.id, status: "FAILED", created_count: 0, updated_count: 0, skipped_count: fresh.skip_count, error_count: 1, detail: "Square is not connected. Export the CSV or finish the connection step." };
  }

  const host = squareHost(input.environment);
  let created = 0;
  let updated = 0;
  let errors = 0;
  const actionable = fresh.rows.filter((row) => row.action !== "SKIP");
  for (const [index, row] of actionable.entries()) {
    const item = items.find((candidate) => candidate.id === row.catalog_item_id);
    if (!item || item.is_sample) continue;
    const body = {
      idempotency_key: `cb-${run.id}-cat-${index}`.slice(0, 128),
      object: {
        type: "ITEM",
        id: item.square_item_id || row.square_object_ref,
        version: item.square_catalog_version ? Number(item.square_catalog_version) : undefined,
        item_data: {
          name: item.title,
          variations: [
            {
              type: "ITEM_VARIATION",
              id: item.square_variation_id || `${row.square_object_ref}_v`,
              item_variation_data: {
                name: "Regular",
                sku: item.sku,
                upc: item.isbn_13 || item.upc || undefined,
                pricing_type: item.retail_price_cents === null ? "VARIABLE_PRICING" : "FIXED_PRICING",
                price_money: item.retail_price_cents === null ? undefined : { amount: item.retail_price_cents, currency: "USD" },
                track_inventory: row.track_inventory,
              },
            },
          ],
        },
      },
    };
    const response = await fetch(`${host}/v2/catalog/object`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        "content-type": "application/json",
        "square-version": "2025-10-16",
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as {
      catalog_object?: { id?: string; version?: number; item_data?: { variations?: Array<{ id?: string }> } };
    } | null;
    if (!response.ok) {
      errors += 1;
      break;
    }
    await sql(
      `update catalog_items set square_item_id = $3, square_variation_id = $4, square_catalog_version = $5, square_synced_at = now(), updated_at = now()
       where store_id = $1 and id = $2`,
      [input.storeId, item.id, payload?.catalog_object?.id ?? null, payload?.catalog_object?.item_data?.variations?.[0]?.id ?? null, payload?.catalog_object?.version ?? null],
    );
    if (row.action === "CREATE") created += 1;
    else updated += 1;
  }
  const status = errors ? (created + updated > 0 ? "PARTIAL" : "FAILED") : "SUCCEEDED";
  await sql(
    `update square_sync_runs
     set status = $3, created_count = $4, updated_count = $5, error_count = $6, completed_at = now(), summary_json = $7::jsonb
     where id = $1 and store_id = $2`,
    [run.id, input.storeId, status, created, updated, errors, JSON.stringify({ created, updated, drinks_untracked: fresh.rows.filter((row) => !row.track_inventory).length })],
  );
  return { sync_run_id: run.id, status, created_count: created, updated_count: updated, skipped_count: fresh.skip_count, error_count: errors, detail: status === "SUCCEEDED" ? "Square catalog updated after approval." : "Square sync stopped before every row finished." };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
