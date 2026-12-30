// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { barcodeSvg, code128Pattern, labelSheetHtml } from "../src/lib/barcode-svg";
import { parseCsv, previewCatalogImport } from "../src/lib/catalog-import";
import { csvEscape } from "../src/lib/money";
import { abebooksCsv, amazonCsv, ebayCsv, squareCsv, type CatalogExportRow } from "../src/lib/exports";
import { exportedCellsAreSafe, validateExportRows } from "../src/lib/export-validate";
import { normalizeFloorScan } from "../src/lib/floor-scan";
import { applyScanBatch } from "../src/lib/scan-batch";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { quarantineSquareWebhook } from "../src/lib/webhook-quarantine";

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

function marketItem(overrides: Partial<CatalogExportRow> = {}): CatalogExportRow {
  return {
    sku: "TPP-USD-202612-0009",
    title: "To Kill a Mockingbird",
    author: "Harper Lee",
    isbn_13: "9780061120084",
    upc: null,
    item_type: "book_used",
    condition_grade: "LN",
    retail_price_cents: 800,
    cost_cents: 200,
    qty_on_hand: 1,
    reorder_point: null,
    notes: null,
    condition_notes: "Clean copy",
    publisher: "Harper",
    publication_year: 2006,
    binding: "paperback",
    online_eligible: true,
    online_channels: ["EBY"],
    online_status: "DRAFT_READY",
    online_sku: "TPP-EBY-202612-0001",
    online_list_price_cents: 1499,
    estimated_online_net_cents: 824,
    online_net_floor_cents: 800,
    cover_url: "https://covers.openlibrary.org/b/id/1-M.jpg",
    image_urls: ["https://covers.openlibrary.org/b/id/1-M.jpg"],
    buyer_condition_note: "Tight spine, light shelf wear",
    archived_at: null,
    track_inventory_in_square: true,
    price_variable: false,
    square_item_id: null,
    ...overrides,
  };
}

describe("milestone 7 cutover, exports, and floor readiness", () => {
  it("adds buyer condition notes, client scan ids, and FORCE RLS on every public table", async () => {
    const db = await migratedDb();
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_name = 'catalog_items'
          and column_name in ('online_list_price_cents','image_urls','buyer_condition_note')`,
    );
    expect(columns.rows.map((row) => row.column_name).sort()).toEqual([
      "buyer_condition_note",
      "image_urls",
      "online_list_price_cents",
    ]);
    const scanCol = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'floor_scan_events' and column_name = 'client_scan_id'`,
    );
    expect(scanCol.rows).toHaveLength(1);
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'schema_migrations'`,
    );
    expect(forced.rows.length).toBeGreaterThan(20);
    expect(forced.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);
    await db.close();
  });

  it("accepts PLU 4100-4499 and keeps ISBN normalization", () => {
    expect(normalizeFloorScan("4100").code_type).toBe("PLU");
    expect(normalizeFloorScan("4499").code_type).toBe("PLU");
    expect(normalizeFloorScan("4500").rejected).toBe(true);
    expect(normalizeFloorScan("9780306809422").normalized_isbn13).toBe("9780306809422");
  });

  it("escapes CSV formula injection and keeps marketplace formatting", () => {
    expect(csvEscape("=CMD()")).toBe("'=CMD()");
    expect(csvEscape("+1+1")).toBe("'+1+1");
    expect(csvEscape("-2+3")).toBe("'-2+3");
    expect(csvEscape("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvEscape("\tTAB")).toBe("'\tTAB");
    const ebay = ebayCsv([marketItem({ title: "=HYPERLINK(\"http://evil\")" })]);
    expect(ebay).toContain("Item photo URL");
    expect(ebay).toContain("14.99");
    expect(ebay).toContain("Tight spine, light shelf wear");
    expect(ebay).toContain("'=HYPERLINK");
    expect(exportedCellsAreSafe(ebay)).toBe(true);
    const amazon = amazonCsv([marketItem({ online_channels: ["AMZ"], online_sku: "TPP-AMZ-202612-0001" })]);
    expect(amazon.split("\n")[0]).toContain("product-id");
    const blocked = validateExportRows("amazon", [marketItem({
      online_channels: ["AMZ"],
      online_sku: "TPP-AMZ-202612-0001",
      estimated_online_net_cents: 799,
    })]);
    expect(blocked.included).toBe(0);
    expect(blocked.excluded.some((row) => row.reason.includes("$8.00"))).toBe(true);
    const square = squareCsv("The Printed Page", [marketItem({ online_eligible: false, item_type: "book_new", condition_grade: "NEW" })]);
    expect(square.split("\n")[0]).toContain("Token");
    expect(abebooksCsv([marketItem({ online_channels: ["ABE"], online_sku: "TPP-ABE-202612-0001" })])).toContain("9780061120084");
  });

  it("replays offline scan batches by client_scan_id without duplicating stock", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const first = await applyScanBatch(store!.id, "user:dev", [{
      idempotency_key: key,
      client_scan_id: "scan-client-1",
      raw_barcode: "9780143127741",
      qty_delta: 1,
      shelf_code: "TEX-01-A",
      source: "hid_wedge",
    }]);
    const second = await applyScanBatch(store!.id, "user:dev", [{
      idempotency_key: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      client_scan_id: "scan-client-1",
      raw_barcode: "9780143127741",
      qty_delta: 1,
      shelf_code: "TEX-01-A",
      source: "hid_wedge",
    }]);
    expect(first[0]?.status).not.toBe("REJECTED");
    expect(second[0]?.status).toBe("REPLAYED");
    const copies = await sqlOne<{ n: string }>(
      `select count(*)::text as n from floor_scan_events where store_id = $1 and client_scan_id = 'scan-client-1'`,
      [store!.id],
    );
    expect(copies?.n).toBe("1");
    expect(second[0]?.already_processed).toBe(true);
  });

  it("deduplicates eight concurrent floor scans that share one client_scan_id", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", store!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", store!.id, "Dev Viewer"],
      );
    }
    const isbn = "9780140449136";
    const clientScanId = `scan-race-${crypto.randomUUID()}`;
    const before = await sqlOne<{ copies: string; units: string }>(
      `select count(*)::text as copies, coalesce(sum(qty_on_hand),0)::text as units
         from catalog_items
        where store_id = $1 and isbn_13 = $2 and item_type = 'book_used' and archived_at is null`,
      [store!.id, isbn],
    );
    const { POST } = await import("../src/app/api/v1/inventory/scans/batch/route");
    const responses = await Promise.all(Array.from({ length: 8 }, () => POST(new Request("http://127.0.0.1:43123/api/v1/inventory/scans/batch", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-cypressbound-csrf": "cypressbound",
        host: "127.0.0.1:43123",
        origin: "http://127.0.0.1:43123",
        "x-store-id": store!.id,
        "idempotency-key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        scans: [{
          idempotency_key: crypto.randomUUID(),
          client_scan_id: clientScanId,
          raw_barcode: isbn,
          qty_delta: 1,
          shelf_code: "TEX-01-A",
          source: "hid_wedge",
        }],
      }),
    }))));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 500)).toEqual([]);
    expect(statuses.every((status) => status === 200 || status === 202)).toBe(true);
    const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{
      data?: { results?: Array<{ status: string; already_processed?: boolean }> };
    }>));
    const replayed = bodies.filter((body) => body.data?.results?.[0]?.already_processed === true);
    expect(replayed.length).toBeGreaterThanOrEqual(7);
    clearTenantContext();
    const after = await sqlOne<{ copies: string; units: string }>(
      `select count(*)::text as copies, coalesce(sum(qty_on_hand),0)::text as units
         from catalog_items
        where store_id = $1 and isbn_13 = $2 and item_type = 'book_used' and archived_at is null`,
      [store!.id, isbn],
    );
    expect(Number(after?.copies ?? 0) - Number(before?.copies ?? 0)).toBe(1);
    expect(Number(after?.units ?? 0) - Number(before?.units ?? 0)).toBe(1);
    const events = await sqlOne<{ n: string }>(
      `select count(*)::text as n from floor_scan_events where store_id = $1 and client_scan_id = $2`,
      [store!.id, clientScanId],
    );
    expect(events?.n).toBe("1");
    clearTenantContext();
  }, 30000);

  it("keeps unmapped Square quarantine events off a second tenant store", async () => {
    clearTenantContext();
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }
    const storeB = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address, is_flagship)
       values ($1,'Store B','Store B','100 Test Street', false)
       returning id`,
      [`store-b-${crypto.randomUUID().slice(0, 8)}`],
    );
    await sql(`insert into store_settings (store_id) values ($1)`, [storeB!.id]);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", storeB!.id, "Store B Owner"],
    );
    const storeBSlug = await sqlOne<{ slug: string }>(`select slug from stores where id = $1`, [storeB!.id]);
    await quarantineSquareWebhook({
      eventId: `evt-p1-open-${crypto.randomUUID()}`,
      eventType: "inventory.count.updated",
      locationId: "UNKNOWN-LOC-P1",
      reason: "UNMAPPED_LOCATION",
      payload: { event_id: "evt-p1-open" },
    });
    await quarantineSquareWebhook({
      eventId: `evt-p1-dismiss-${crypto.randomUUID()}`,
      eventType: "payment.updated",
      locationId: null,
      reason: "MALFORMED_ROUTING",
      payload: { event_id: "evt-p1-dismiss" },
    });
    const openRows = await sql<{ id: string; square_event_id: string }>(
      `select id, square_event_id from square_webhook_quarantine
        where status = 'OPEN' and store_id is null and square_location_id in ('UNKNOWN-LOC-P1')
           or (status = 'OPEN' and store_id is null and reason = 'MALFORMED_ROUTING' and square_event_id like 'evt-p1-dismiss-%')
        order by received_at desc`,
    );
    expect(openRows.length).toBeGreaterThanOrEqual(2);
    const mapTarget = openRows.find((row) => row.square_event_id.startsWith("evt-p1-open-"));
    const dismissTarget = openRows.find((row) => row.square_event_id.startsWith("evt-p1-dismiss-"));
    expect(mapTarget).toBeTruthy();
    expect(dismissTarget).toBeTruthy();

    const { GET: healthGet } = await import("../src/app/api/v1/staff/integrations/route");
    const storeBHealth = await healthGet(new Request(`http://127.0.0.1:43123/api/v1/staff/integrations?store=${storeBSlug!.slug}`));
    expect(storeBHealth.status).toBe(200);
    expect(await storeBHealth.json()).toMatchObject({ quarantine_open: 0 });

    const { GET: listQuarantine, POST: reviewQuarantine } = await import("../src/app/api/v1/staff/webhooks/quarantine/route");
    const storeBList = await listQuarantine(new Request(`http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=${storeBSlug!.slug}`));
    expect(storeBList.status).toBe(200);
    const storeBListed = await storeBList.json() as { events: Array<{ id: string }> };
    expect(storeBListed.events).toEqual([]);

    const mapped = await reviewQuarantine(new Request(`http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=${storeBSlug!.slug}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ id: mapTarget!.id, action: "map" }),
    }));
    expect([403, 404]).toContain(mapped.status);
    const dismissed = await reviewQuarantine(new Request(`http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=${storeBSlug!.slug}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ id: dismissTarget!.id, action: "dismiss" }),
    }));
    expect([403, 404]).toContain(dismissed.status);

    clearTenantContext();
    const stillOpen = await sql<{ id: string; status: string; store_id: string | null }>(
      `select id, status, store_id from square_webhook_quarantine where id in ($1, $2) order by id`,
      [mapTarget!.id, dismissTarget!.id],
    );
    expect(stillOpen).toHaveLength(2);
    expect(stillOpen.every((row) => row.status === "OPEN" && row.store_id == null)).toBe(true);

    const flagshipHealth = await healthGet(new Request("http://127.0.0.1:43123/api/v1/staff/integrations?store=the-printed-page-ingram"));
    expect(flagshipHealth.status).toBe(200);
    const flagshipBody = await flagshipHealth.json() as { quarantine_open: number };
    expect(flagshipBody.quarantine_open).toBeGreaterThanOrEqual(2);
    const flagshipList = await listQuarantine(new Request("http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=the-printed-page-ingram"));
    const flagshipListed = await flagshipList.json() as { events: Array<{ id: string }> };
    expect(flagshipListed.events.some((event) => event.id === mapTarget!.id)).toBe(true);
    expect(flagshipListed.events.some((event) => event.id === dismissTarget!.id)).toBe(true);
  });

  it("isolates quarantined webhooks across tenants under FORCE RLS", async () => {
    const db = await migratedDb();
    const a = await db.query<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const b = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('store-b','B','B','B') returning id`);
    await db.query(`insert into store_memberships (user_sub, store_id, role) values ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER')`, [a.rows[0].id, b.rows[0].id]);
    await db.query(
      `insert into square_webhook_quarantine (square_event_id, event_type, square_location_id, reason, payload, status, mapped_store_id)
       values ('evt-a','inventory.count.updated','LOC-A','UNMAPPED_LOCATION','{}'::jsonb,'MAPPED',$1),
              ('evt-open','payment.updated',null,'MALFORMED_ROUTING','{}'::jsonb,'OPEN',null)`,
      [a.rows[0].id],
    );
    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [b.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    const hidden = await db.query<{ square_event_id: string }>(`select square_event_id from square_webhook_quarantine order by square_event_id`);
    expect(hidden.rows).toEqual([]);
    await db.query(`select set_config('app.current_store_id', $1, false)`, [a.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:a', false)`);
    const visible = await db.query<{ square_event_id: string }>(`select square_event_id from square_webhook_quarantine order by square_event_id`);
    expect(visible.rows.map((row) => row.square_event_id)).toEqual(["evt-a", "evt-open"]);
    await db.close();
  });

  it("previews catalog CSV rows and builds printable barcode labels", async () => {
    const parsed = parseCsv("sku,title,isbn_13,qty_on_hand\nABC,=CMD(),9780143127741,1");
    expect(parsed.rows[0]?.title).toBe("=CMD()");
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const preview = await previewCatalogImport(store!.id, parsed.rows);
    expect(preview[0]?.title).toBe("=CMD()");
    expect(code128Pattern("9780143127741").length).toBeGreaterThan(20);
    expect(barcodeSvg("9780143127741")).toContain("<svg");
    const html = labelSheetHtml([{
      sku: "TPP-USD-1",
      isbn_13: "9780143127741",
      title: "Label Book",
      condition_grade: "VG",
      shelf_bin: "TEX-01-A",
      retail_price_cents: 500,
    }], "avery5160");
    expect(html).toContain("2.625in");
    expect(html).toContain("TEX-01-A");
    expect(labelSheetHtml([], "thermal")).toContain("2in 1in");
  });

  it("keeps owner plan-tier writes locked and serves integrations without secrets", async () => {
    await ensureStoreReady();
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 limit 1`, ["user:dev"]);
    if (!member) {
      const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }
    const { PUT } = await import("../src/app/api/v1/staff/branding/route");
    const upgrade = await PUT(new Request("http://127.0.0.1:43123/api/v1/staff/branding?store=the-printed-page-ingram", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ white_label_tier: "PRO" }),
    }));
    expect(upgrade.status).toBe(403);
    expect(await upgrade.json()).toMatchObject({ code: "PLAN_TIER_READ_ONLY" });
    const { GET } = await import("../src/app/api/v1/staff/integrations/route");
    const health = await GET(new Request("http://127.0.0.1:43123/api/v1/staff/integrations?store=the-printed-page-ingram"));
    expect(health.status).toBe(200);
    const body = await health.json() as { square: { webhook_url: string; token_present: boolean }; google_books: { status: string } };
    expect(body.square.webhook_url).toContain("/api/webhooks/square");
    expect(JSON.stringify(body)).not.toMatch(/sq0|Bearer |api[_-]?key/i);
    expect(["KEY_CONFIGURED", "OPEN_LIBRARY_FALLBACK"]).toContain(body.google_books.status);

    const { POST } = await import("../src/app/api/v1/staff/catalog/import/route");
    const dry = await POST(new Request("http://127.0.0.1:43123/api/v1/staff/catalog/import?store=the-printed-page-ingram", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({
        dry_run: true,
        csv: "title,isbn_13,item_type,qty_on_hand,retail_price\nDry Run Book,9780143127741,book_new,1,12.00",
      }),
    }));
    expect(dry.status).toBe(200);
    const dryBody = await dry.json() as { dry_run: boolean; summary: { insert: number } };
    expect(dryBody.dry_run).toBe(true);

    await quarantineSquareWebhook({
      eventId: "evt-m7-open",
      eventType: "inventory.count.updated",
      locationId: "UNKNOWN-LOC",
      reason: "UNMAPPED_LOCATION",
      payload: { event_id: "evt-m7-open" },
    });
    const { GET: listQuarantine, POST: reviewQuarantine } = await import("../src/app/api/v1/staff/webhooks/quarantine/route");
    const listed = await listQuarantine(new Request("http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=the-printed-page-ingram"));
    expect(listed.status).toBe(200);
    const listedBody = await listed.json() as { events: Array<{ id: string; square_event_id: string }> };
    const open = listedBody.events.find((event) => event.square_event_id === "evt-m7-open");
    expect(open).toBeTruthy();
    const mapped = await reviewQuarantine(new Request("http://127.0.0.1:43123/api/v1/staff/webhooks/quarantine?store=the-printed-page-ingram", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ id: open!.id, action: "map" }),
    }));
    expect(mapped.status).toBe(200);

    const { GET: previewExport } = await import("../src/app/api/v1/staff/exports/[kind]/route");
    const squarePreview = await previewExport(
      new Request("http://127.0.0.1:43123/api/v1/staff/exports/square?store=the-printed-page-ingram&preview=1"),
      { params: Promise.resolve({ kind: "square" }) },
    );
    expect(squarePreview.status).toBe(200);
    const squareBody = await squarePreview.json() as { included: number; formula_safe: boolean };
    expect(squareBody.formula_safe).toBe(true);

    const commit = await POST(new Request("http://127.0.0.1:43123/api/v1/staff/catalog/import?store=the-printed-page-ingram", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({
        dry_run: false,
        csv: "sku,title,isbn_13,item_type,qty_on_hand,retail_price,buyer_condition_note\nM7-IMPORT-1,Import Book,9780143127741,book_new,1,12.00,Clean copy",
      }),
    }));
    expect(commit.status).toBe(200);
    const again = await POST(new Request("http://127.0.0.1:43123/api/v1/staff/catalog/import?store=the-printed-page-ingram", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({
        dry_run: false,
        csv: "sku,title,isbn_13,item_type,qty_on_hand,retail_price,buyer_condition_note\nM7-IMPORT-1,Import Book,9780143127741,book_new,1,12.00,Clean copy",
      }),
    }));
    const againBody = await again.json() as { inserted: number; updated: number };
    expect(againBody.inserted).toBe(0);
    expect(againBody.updated).toBe(1);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
