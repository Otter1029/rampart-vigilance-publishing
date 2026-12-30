// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mutationGuard } from "../src/lib/request-guard";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";
import { exportedCellsAreSafe } from "../src/lib/export-validate";
import { decryptSecret } from "../src/lib/secrets";
import { summarizeExpectedReceived } from "../src/lib/receiving";

const SRC = path.resolve(__dirname, "../src");
const STORE = "the-printed-page-ingram";
const EXISTING_ISBN = "9781416591061";
const NEW_ISBN = "9781234567897";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function walk(target: string): Promise<string[]> {
  const entries = await readdir(target, { withFileTypes: true }).catch(() => null);
  if (!entries) return [target];
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...await walk(next));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(next);
  }
  return files;
}

async function restoreDevOwner() {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
}

async function flagshipId() {
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
  return flagship!.id;
}

async function makePurchaseOrder(title: string, qty: number, isbn = EXISTING_ISBN) {
  const storeId = await flagshipId();
  const vendor = await sqlOne<{ id: string; distributor_channel: string }>(
    `select id, distributor_channel from vendors where store_id = $1 and vendor_code = 'INGRAM'`,
    [storeId],
  );
  const po = await sqlOne<{ id: string; po_number: string }>(
    `insert into purchase_orders (store_id, po_number, vendor_id, distributor_channel, status, order_date, is_sample)
     values ($1,$2,$3,$4,'DRAFT', current_date, false)
     returning id, po_number`,
    [storeId, `ING-M13-${randomUUID().slice(0, 8)}`, vendor!.id, vendor!.distributor_channel],
  );
  await sql(
    `insert into purchase_order_lines (store_id, purchase_order_id, line_no, isbn_13, description, qty_ordered)
     values ($1,$2,1,$3,$4,$5)`,
    [storeId, po!.id, isbn, title, qty],
  );
  return po!;
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("milestone 13 wholesale receiving and special orders", () => {
  it("exports a formula-safe Ingram order file and marks the purchase order ordered", async () => {
    await restoreDevOwner();
    const po = await makePurchaseOrder("=CMD()", 2);
    const { PATCH } = await import("../src/app/api/wholesale/settings/route");
    const saved = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ store_account_code: "ACCT-19", ingram_account_number: "ING-1" }),
    }));
    expect(saved.status).toBe(200);

    const { GET } = await import("../src/app/api/wholesale/ingram-order/route");
    const exported = await GET(new Request(`http://127.0.0.1:43123/api/wholesale/ingram-order?store=${STORE}&po=${po.id}`, {
      headers: headers(),
    }));
    const csv = await exported.text();
    expect(exported.status).toBe(200);
    expect(csv).toContain("PO Number,Account Code,ISBN-13,Quantity,Title");
    expect(csv).toContain(po.po_number);
    expect(csv).toContain("ACCT-19");
    expect(csv).toContain(EXISTING_ISBN);
    expect(csv).toContain("'=CMD()");
    expect(exportedCellsAreSafe(csv)).toBe(true);

    const { POST } = await import("../src/app/api/wholesale/orders/[id]/ordered/route");
    const marked = await POST(new Request(`http://127.0.0.1:43123/api/wholesale/orders/${po.id}/ordered?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    }), { params: Promise.resolve({ id: po.id }) });
    const markedBody = await marked.json() as { order?: { status: string }; error?: string };
    expect(marked.status, markedBody.error).toBe(200);
    expect(markedBody.order?.status).toBe("ORDERED");
  });

  it("receives a box, counts shortages and overages, increments stock, and marks matching special orders arrived", async () => {
    await restoreDevOwner();
    const storeId = await flagshipId();
    const before = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and isbn_13 = $2 and archived_at is null order by updated_at desc limit 1`,
      [storeId, EXISTING_ISBN],
    );
    const po = await makePurchaseOrder("Empire of the Summer Moon", 3);
    const { POST: createOrder } = await import("../src/app/api/special-orders/route");
    const created = await createOrder(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        customer_name: "Ada Reader",
        customer_contact: "ada@example.com",
        title: "Empire of the Summer Moon",
        isbn_13: EXISTING_ISBN,
        qty: 1,
      }),
    }));
    const createdBody = await created.json() as { order?: { id: string; status: string; order_label: string }; error?: string };
    expect(created.status, createdBody.error).toBe(201);
    expect(createdBody.order?.order_label).toMatch(/^#SO-\d{4}$/);

    const summary = summarizeExpectedReceived(
      [{ isbn_13: EXISTING_ISBN, title: "Empire", qty: 3 }],
      [{ isbn_13: EXISTING_ISBN, qty: 1 }, { isbn_13: NEW_ISBN, qty: 2, title: "New arrival" }],
    );
    expect(summary.shortage_count).toBe(2);
    expect(summary.overage_count).toBe(2);

    const { POST } = await import("../src/app/api/receiving/shipments/route");
    const received = await POST(new Request(`http://127.0.0.1:43123/api/receiving/shipments?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        po_id: po.id,
        carton_number: "BOX-7",
        packing_list: `${EXISTING_ISBN},1\n${NEW_ISBN},2`,
      }),
    }));
    const body = await received.json() as {
      banner?: string;
      summary?: { shortage_count: number; overage_count: number; total_received: number };
      matched_special_orders?: Array<{ id: string; status: string }>;
      error?: string;
    };
    expect(received.status, body.error).toBe(201);
    expect(body.summary?.shortage_count).toBe(2);
    expect(body.summary?.overage_count).toBe(2);
    expect(body.banner).toBe("Special order arrived — ready to notify customer!");
    expect(body.matched_special_orders?.[0]?.status).toBe("ARRIVED");

    const after = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and isbn_13 = $2 and archived_at is null order by updated_at desc limit 1`,
      [storeId, EXISTING_ISBN],
    );
    expect(after!.qty_on_hand).toBe((before?.qty_on_hand ?? 0) + 1);
    const createdItem = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and isbn_13 = $2`,
      [storeId, NEW_ISBN],
    );
    expect(createdItem?.qty_on_hand).toBe(2);
    const line = await sqlOne<{ qty_received: number }>(
      `select qty_received from purchase_order_lines where store_id = $1 and purchase_order_id = $2`,
      [storeId, po.id],
    );
    expect(line?.qty_received).toBe(1);
    const special = await sqlOne<{ status: string }>(`select status from special_orders where id = $1`, [createdBody.order!.id]);
    expect(special?.status).toBe("ARRIVED");
  });

  it("creates special orders, filters each status, and records the customer notice time", async () => {
    await restoreDevOwner();
    const { POST, GET } = await import("../src/app/api/special-orders/route");
    const { PATCH } = await import("../src/app/api/special-orders/[id]/route");
    const created = await POST(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        customer_name: "Bea Reader",
        customer_contact: "830-555-0199",
        title: "Preorder title",
        isbn_13: EXISTING_ISBN,
        author: "S. C. Gwynne",
        qty: 1,
        order_kind: "PRE_ORDER",
        release_date: "2027-03-01",
        deposit_cents: 500,
        notes: "Call when it lands",
      }),
    }));
    const order = (await created.json() as { order: { id: string; status: string; order_label: string } }).order;
    expect(created.status).toBe(201);
    expect(order.status).toBe("REQUESTED");

    const listed = await GET(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}&status=REQUESTED`, { headers: headers() }));
    const listedBody = await listed.json() as { orders: Array<{ id: string; status: string }> };
    expect(listedBody.orders.some((row) => row.id === order.id && row.status === "REQUESTED")).toBe(true);
    expect(listedBody.orders.every((row) => row.status === "REQUESTED")).toBe(true);

    const wholesale = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${order.id}?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ action: "add_to_wholesale" }),
    }), { params: Promise.resolve({ id: order.id }) });
    expect((await wholesale.json() as { order: { status: string } }).order.status).toBe("ORDERED");

    const arrived = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${order.id}?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ action: "mark_arrived" }),
    }), { params: Promise.resolve({ id: order.id }) });
    expect((await arrived.json() as { order: { status: string } }).order.status).toBe("ARRIVED");

    const notified = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${order.id}?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ action: "notify" }),
    }), { params: Promise.resolve({ id: order.id }) });
    const notifiedBody = await notified.json() as { order: { status: string; arrival_notified_at: string | null }; delivery_mode: string };
    expect(notifiedBody.order.status).toBe("READY_FOR_PICKUP");
    expect(notifiedBody.order.arrival_notified_at).toBeTruthy();
    expect(notifiedBody.delivery_mode).toBe("LOCAL_LOG");

    const ready = await GET(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}&status=READY_FOR_PICKUP`, { headers: headers() }));
    const readyBody = await ready.json() as { orders: Array<{ id: string; status: string }> };
    expect(readyBody.orders.every((row) => row.status === "READY_FOR_PICKUP")).toBe(true);
    expect(readyBody.orders.some((row) => row.id === order.id)).toBe(true);

    const picked = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${order.id}?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ action: "picked_up" }),
    }), { params: Promise.resolve({ id: order.id }) });
    expect((await picked.json() as { order: { status: string } }).order.status).toBe("PICKED_UP");

    const second = await POST(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ customer_name: "Cancel Me", customer_contact: "cancel@example.com", title: "Another book" }),
    }));
    const secondId = (await second.json() as { order: { id: string } }).order.id;
    const cancelled = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${secondId}?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ action: "cancel" }),
    }), { params: Promise.resolve({ id: secondId }) });
    expect((await cancelled.json() as { order: { status: string } }).order.status).toBe("CANCELLED");

    for (const status of ["ORDERED", "ARRIVED", "READY_FOR_PICKUP", "PICKED_UP", "CANCELLED"]) {
      const filtered = await GET(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}&status=${status}`, { headers: headers() }));
      const rows = (await filtered.json() as { orders: Array<{ status: string }> }).orders;
      expect(rows.every((row) => row.status === status)).toBe(true);
    }
  });

  it("validates partner links, exposes them publicly, and keeps clerk and store boundaries", async () => {
    await restoreDevOwner();
    const { PATCH, GET } = await import("../src/app/api/wholesale/settings/route");
    for (const bad of ["javascript:alert(1)", "http://bookshop.org/shop/printed", "https://example.com/shop"]) {
      const rejected = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ bookshop_org_url: bad, libro_fm_url: "" }),
      }));
      expect(rejected.status).toBe(400);
    }
    const wrongLibro = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ bookshop_org_url: "", libro_fm_url: "https://bookshop.org/shop/printed" }),
    }));
    expect(wrongLibro.status).toBe(400);

    const saved = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        bookshop_org_url: "https://bookshop.org/shop/printedpage",
        libro_fm_url: "https://libro.fm/printedpage",
      }),
    }));
    expect(saved.status).toBe(200);
    const settings = await GET(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, { headers: headers() }));
    const settingsBody = await settings.json() as { partners: { bookshopOrgUrl: string; libroFmUrl: string } };
    expect(settingsBody.partners.bookshopOrgUrl).toContain("https://bookshop.org/");
    expect(settingsBody.partners.libroFmUrl).toContain("https://libro.fm/");

    const keyRow = await sqlOne<{ key_plain: string }>(
      `select k.key_plain from store_public_keys k join stores s on s.id = k.store_id
        where s.slug = $1 and k.is_active = true and k.revoked_at is null
        order by k.created_at desc limit 1`,
      [STORE],
    );
    const key = decryptSecret(keyRow?.key_plain)?.trim() || "";
    const publicHeaders = {
      origin: "https://cypressbound.apps.grok.bot",
      "x-cypressbound-public-key": key,
      "x-cypressbound-embed-origin": "https://cypressbound.apps.grok.bot",
    };
    const { GET: config } = await import("../src/app/api/v1/public/[storeSlug]/widgets/config/route");
    const configResponse = await config(new Request(`https://cypressbound.apps.grok.bot/api/v1/public/${STORE}/widgets/config`, {
      headers: publicHeaders,
    }), { params: Promise.resolve({ storeSlug: STORE }) });
    expect(configResponse).toBeTruthy();
    const configBody = await configResponse!.json() as { bookshopOrgUrl?: string; libroFmUrl?: string };
    expect(configResponse?.status).toBe(200);
    expect(configBody.bookshopOrgUrl).toContain("bookshop.org");
    expect(configBody.libroFmUrl).toContain("libro.fm");

    const storeId = await flagshipId();
    await sql(
      `insert into catalog_items (store_id, item_type, sku, isbn_13, title, condition_grade, qty_on_hand, metadata_source, shelf_section)
       values ($1,'book_new',$2,$3,'Out of stock partner title','NEW',0,'test','NEW-TEXANA')`,
      [storeId, `oos-${randomUUID().slice(0, 8)}`, NEW_ISBN],
    );
    const { GET: search } = await import("../src/app/api/public/[storeSlug]/embed/search/route");
    const searchResponse = await search(new Request(`https://cypressbound.apps.grok.bot/api/public/${STORE}/embed/search?q=Out%20of%20stock%20partner`, {
      headers: publicHeaders,
    }), { params: Promise.resolve({ storeSlug: STORE }) });
    expect(searchResponse).toBeTruthy();
    const searchBody = await searchResponse!.json() as { bookshopOrgUrl?: string; outOfStock?: Array<{ title: string }> };
    expect(searchResponse?.status).toBe(200);
    expect(searchBody.bookshopOrgUrl).toContain("bookshop.org");
    expect(searchBody.outOfStock?.some((row) => row.title === "Out of stock partner title")).toBe(true);

    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [STORE]);
    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship!.id]);
    const clerkSettings = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ bookshop_org_url: "https://bookshop.org/shop/clerk" }),
    }));
    expect(clerkSettings.status).toBe(403);
    const po = await makePurchaseOrder("Clerk export", 1);
    const { GET: exportOrder } = await import("../src/app/api/wholesale/ingram-order/route");
    const clerkExport = await exportOrder(new Request(`http://127.0.0.1:43123/api/wholesale/ingram-order?store=${STORE}&po=${po.id}`, {
      headers: headers(),
    }));
    expect(clerkExport.status).toBe(403);
    const { POST: createOrder } = await import("../src/app/api/special-orders/route");
    const clerkOrder = await createOrder(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ customer_name: "Clerk Guest", customer_contact: "clerk@example.com", title: "Clerk book" }),
    }));
    expect(clerkOrder.status).toBe(201);
    const { POST: receive } = await import("../src/app/api/receiving/shipments/route");
    const clerkReceive = await receive(new Request(`http://127.0.0.1:43123/api/receiving/shipments?store=${STORE}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ packing_list: `${EXISTING_ISBN},1` }),
    }));
    expect(clerkReceive.status).toBe(201);

    await restoreDevOwner();
    const otherId = randomUUID();
    await sql(
      `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
       values ($1,$2,'Other Shop','Other Shop','100 Main Street',825,'America/Chicago', false, 'Other Shop')`,
      [otherId, `other-m13-${otherId.slice(0, 8)}`],
    );
    await sql(`insert into store_settings (store_id) values ($1)`, [otherId]);
    await sql(
      `insert into special_orders (store_id, order_number, customer_name, customer_contact, title, qty, status, created_by_sub)
       values ($1,'SO-9999','Other Customer','other@example.com','Other book',1,'REQUESTED','other-user')`,
      [otherId],
    );
    const { GET: listOrders } = await import("../src/app/api/special-orders/route");
    const visible = await listOrders(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, { headers: headers() }));
    const visibleBody = await visible.json() as { orders: Array<{ customer_name: string }> };
    expect(visibleBody.orders.some((row) => row.customer_name === "Other Customer")).toBe(false);

    const forced = await sql<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('store_wholesale_settings', 'shipment_receipts', 'shipment_receipt_lines', 'special_orders')`,
    );
    expect(forced).toHaveLength(4);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const hidden = await runWithTenant({ userSub: "user:dev", storeId: flagship!.id, role: "OWNER" }, async () => {
      await sql(`set role cypressbound_app`);
      try {
        return await sql<{ customer_name: string }>(`select customer_name from special_orders where customer_name = 'Other Customer'`);
      } finally {
        await sql(`reset role`).catch(() => undefined);
      }
    });
    expect(hidden).toEqual([]);
  });

  it("requires CSRF, uses csrfFetch, avoids looping effects, and keeps owner copy plain", async () => {
    const blocked = await mutationGuard(new Request("http://127.0.0.1:43123/api/special-orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123" },
      body: JSON.stringify({ customer_name: "X" }),
    }));
    expect(blocked?.status).toBe(403);

    const files = [
      path.join(SRC, "components/orders/WholesaleReceivingPanel.tsx"),
      path.join(SRC, "components/orders/SpecialOrdersPanel.tsx"),
      path.join(SRC, "components/m13/PartnerLinksCard.tsx"),
      path.join(SRC, "components/m13/PartnerOrderButtons.tsx"),
      path.join(SRC, "components/newsletter/NewsletterScreen.tsx"),
    ];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      expect(text).toContain("csrfFetch");
      expect(text).not.toMatch(/(?<!csrf)fetch\s*\(/);
    }

    const panels = [
      await readFile(path.join(SRC, "components/orders/WholesaleReceivingPanel.tsx"), "utf8"),
      await readFile(path.join(SRC, "components/orders/SpecialOrdersPanel.tsx"), "utf8"),
      await readFile(path.join(SRC, "components/m13/PartnerLinksCard.tsx"), "utf8"),
      await readFile(path.join(SRC, "components/m13/PartnerOrderButtons.tsx"), "utf8"),
    ].join("\n");
    const effects = [...panels.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\)/g)];
    expect(effects.length).toBeGreaterThan(0);
    for (const effect of effects) {
      expect(effect[1]).not.toMatch(/set(Filter|Orders|PoId|Received)\(/);
      expect(effect[2]).not.toContain("orders");
      expect(effect[2]).not.toContain("received");
    }

    const banned = ["idempotent", "formula-safe", "WCAG", "HID rapid-scan", "DRAFT PO", "CSV FIRST", "vercel.app"];
    const labelBanned = [/\bEDI\b/, /\bASN\b/, /\bSAN\b/, /\bSKU_ID\b/, /\bslug\b/, /\bidempotent\b/];
    const hits: string[] = [];
    const ownerFiles = [
      ...await walk(path.join(SRC, "components/orders")),
      ...await walk(path.join(SRC, "components/m13")),
      path.join(SRC, "components/newsletter/NewsletterScreen.tsx"),
    ];
    for (const file of ownerFiles) {
      const text = await readFile(file, "utf8");
      for (const phrase of banned) {
        if (text.includes(phrase)) hits.push(`${path.relative(SRC, file)}: ${phrase}`);
      }
      if (file.includes(`${path.sep}newsletter${path.sep}`)) continue;
      for (const pattern of labelBanned) {
        if (pattern.test(text)) hits.push(`${path.relative(SRC, file)}: ${pattern}`);
      }
    }
    expect(hits).toEqual([]);

    const css = await readFile(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
    expect(css).toContain(".newsletter-tabs button { border-radius: 999px; padding: 8px 14px;");
    expect(css).toContain("border: 1px solid var(--line)");
    expect(css).toContain(".newsletter-preview-btn { flex-shrink: 0; white-space: nowrap; }");
    const newsletter = await readFile(path.join(SRC, "components/newsletter/NewsletterScreen.tsx"), "utf8");
    expect(newsletter).toContain("newsletter-preview-btn");
    expect(newsletter).toContain("Subject line");
    expect(newsletter).toContain("Search by email or name");
  });
});
