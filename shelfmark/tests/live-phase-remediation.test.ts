// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { decryptSecret } from "../src/lib/secrets";

const SRC = path.resolve(__dirname, "../src");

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

afterEach(async () => {
  await restoreDevOwner();
});

describe("live phase remediation", () => {
  it("loads quick-start once per store and never auto-posts from the mount effect", async () => {
    const app = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    const drawer = await readFile(path.join(SRC, "components/m2/CustomerDrawer.tsx"), "utf8");
    expect(app).toContain("quickStartStore.current === storeId");
    expect(app).toContain("`/api/quick-start?${storeQueryRef.current}`");
    const mountEffect = app.slice(app.indexOf("quickStartStore.current === storeId"), app.indexOf("const markChecklist"));
    expect(mountEffect).toContain("/api/quick-start?");
    expect(mountEffect).not.toContain('method: "POST"');
    expect(app).toContain("const markChecklist = useCallback");
    expect(drawer).toContain("if (open) opened.current?.()");
    expect(drawer).not.toContain("[open, onOpened]");
  });

  it("edits inventory and refuses a silent duplicate ISBN", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const isbn = "9780306809422";
    await sql(`delete from catalog_items where store_id = $1 and isbn_13 = $2`, [flagship!.id, isbn]);
    const { POST } = await import("../src/app/api/catalog/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/catalog?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        item_type: "book_new",
        title: "Phase ISBN Book",
        author: "Test Author",
        isbn_13: isbn,
        condition_grade: "NEW",
        qty_on_hand: 2,
        retail_price_cents: 1800,
        shelf_section: "FIC",
        shelf_bin: "A1",
      }),
    }));
    expect(created.status).toBe(200);
    const createdBody = await created.json() as { item: { id: string; qty_on_hand: number; title: string } };
    expect(createdBody.item.title).toBe("Phase ISBN Book");
    expect(`Saved ${createdBody.item.title}.`).toBe("Saved Phase ISBN Book.");

    const duplicate = await POST(new Request("http://127.0.0.1:43123/api/catalog?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        item_type: "book_new",
        title: "Phase ISBN Book",
        isbn_13: isbn,
        qty_on_hand: 1,
        retail_price_cents: 1800,
      }),
    }));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: "ALREADY_IN_INVENTORY" });

    const { PATCH } = await import("../src/app/api/catalog/[id]/route");
    const edited = await PATCH(new Request(`http://127.0.0.1:43123/api/catalog/${createdBody.item.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        title: "Phase ISBN Book Edited",
        author: "Edited Author",
        retail_price_cents: 2100,
        qty_on_hand: 4,
        condition_grade: "NEW",
        shelf_section: "FIC",
        shelf_bin: "B2",
        reorder_point: 3,
        online_eligible: false,
      }),
    }), { params: Promise.resolve({ id: createdBody.item.id }) });
    expect(edited.status).toBe(200);
    const editedBody = await edited.json() as { item: { title: string; qty_on_hand: number; reorder_point: number; retail_price_cents: number } };
    expect(editedBody.item.title).toBe("Phase ISBN Book Edited");
    expect(editedBody.item.qty_on_hand).toBe(4);
    expect(editedBody.item.reorder_point).toBe(3);
    expect(editedBody.item.retail_price_cents).toBe(2100);

    const floor = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(floor).toContain("Already in inventory — Edit or add stock (+1)");
    expect(floor).toContain("Add as separate copy/condition");
    expect(floor).toContain(">Edit</button>");
  });

  it("lists team members for PIN setup and returns the real PIN error", async () => {
    await restoreDevOwner();
    const { GET } = await import("../src/app/api/v1/staff/memberships/route");
    const members = await GET(new Request("http://127.0.0.1:43123/api/v1/staff/memberships?store=the-printed-page-ingram", { headers: headers() }));
    expect(members.status).toBe(200);
    const body = await members.json() as { members: Array<{ user_sub: string; role: string }> };
    expect(body.members.some((member) => member.user_sub === "user:dev" && member.role === "OWNER")).toBe(true);

    const { PUT } = await import("../src/app/api/v1/staff/pins/route");
    const missing = await PUT(new Request("http://127.0.0.1:43123/api/v1/staff/pins?store=the-printed-page-ingram", {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({ user_sub: "user:missing", display_name: "Nobody", pin: "2468" }),
    }));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: "That person is not on this store team." });

    const settings = await readFile(path.join(SRC, "components/m12/MobileHardwareSettingsCard.tsx"), "utf8");
    const modal = await readFile(path.join(SRC, "components/m12/ClerkSwitchModal.tsx"), "utf8");
    const app = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(settings).toContain("Team member");
    expect(settings).toContain('type={showPin ? "text" : "password"}');
    expect(settings).not.toContain("Signed-in account id");
    expect(modal).toContain('type={showPin ? "text" : "password"}');
    expect(modal).toContain("setMessage(text)");
    expect(app).toContain("Add a staff PIN in Settings -> Mobile & Counter Hardware first.");
  });

  it("decrements stock on checkout and restocks a refunded return", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const item = await sqlOne<{ id: string; qty_on_hand: number; retail_price_cents: number | null }>(
      `insert into catalog_items (store_id, item_type, sku, title, qty_on_hand, retail_price_cents, condition_grade)
       values ($1, 'book_new', $2, 'Checkout Cart Book', 3, 1000, 'NEW')
       returning id, qty_on_hand, retail_price_cents`,
      [flagship!.id, `PHASE-CART-${Date.now()}`],
    );
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const sold = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        idempotency_key: crypto.randomUUID(),
        subtotal_cents: 1000,
        tax_cents: 83,
        cash_tendered_cents: 2000,
        change_due_cents: 917,
        items: [{ catalog_item_id: item!.id, qty: 1 }],
        tenders: [{ provider: "CASH", amount_cents: 1083 }],
      }),
    }));
    const soldBody = await sold.json() as { order_ref?: string; error?: string; receipt?: { lines: Array<{ title: string }>; change_due_cents: number; store_address: string } };
    expect(sold.status, soldBody.error).toBe(200);
    expect(soldBody.receipt?.lines[0]?.title).toBe("Checkout Cart Book");
    expect(soldBody.receipt?.change_due_cents).toBe(917);
    expect(soldBody.receipt?.store_address).toContain("610 Highway 39");
    const afterSale = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item!.id]);
    expect(afterSale?.qty_on_hand).toBe(2);

    const { GET: sales } = await import("../src/app/api/v1/staff/sales/route");
    const listed = await sales(new Request("http://127.0.0.1:43123/api/v1/staff/sales?store=the-printed-page-ingram", { headers: headers() }));
    expect(listed.status).toBe(200);
    const listedBody = await listed.json() as { sales: Array<{ order_ref: string }> };
    expect(listedBody.sales.some((sale) => sale.order_ref === soldBody.order_ref)).toBe(true);

    const { POST: refund } = await import("../src/app/api/v1/staff/sales/refund/route");
    const refunded = await refund(new Request("http://127.0.0.1:43123/api/v1/staff/sales/refund?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ order_ref: soldBody.order_ref, restock: true, idempotency_key: crypto.randomUUID() }),
    }));
    expect(refunded.status).toBe(200);
    const afterRefund = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item!.id]);
    expect(afterRefund?.qty_on_hand).toBe(3);
  });

  it("serves the flagship widget on the live app origin and keeps widget scripts off vercel.app", async () => {
    await ensureStoreReady();
    const keyRow = await sqlOne<{ key_plain: string | null }>(
      `select k.key_plain from store_public_keys k join stores s on s.id = k.store_id
        where s.slug = 'the-printed-page-ingram' and k.is_active = true and k.revoked_at is null
        order by k.created_at desc limit 1`,
    );
    const key = decryptSecret(keyRow?.key_plain)?.trim() || "";
    expect(key.length).toBeGreaterThan(8);

    const { GET: config } = await import("../src/app/api/v1/public/[storeSlug]/widgets/config/route");
    const configResponse = await config(new Request("https://cypressbound.apps.grok.bot/api/v1/public/the-printed-page-ingram/widgets/config", {
      headers: {
        origin: "https://cypressbound.apps.grok.bot",
        "x-cypressbound-public-key": key,
        "x-cypressbound-embed-origin": "https://cypressbound.apps.grok.bot",
      },
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(configResponse?.status).toBe(200);

    const { GET: search } = await import("../src/app/api/public/[storeSlug]/embed/search/route");
    const searchResponse = await search(new Request("https://cypressbound.apps.grok.bot/api/public/the-printed-page-ingram/embed/search?q=book", {
      headers: {
        origin: "https://cypressbound.apps.grok.bot",
        "x-cypressbound-public-key": key,
        "x-cypressbound-embed-origin": "https://cypressbound.apps.grok.bot",
      },
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(searchResponse?.status).toBe(200);

    const sameOriginConfig = await config(new Request("https://cypressbound.apps.grok.bot/api/v1/public/the-printed-page-ingram/widgets/config", {
      headers: {
        "x-cypressbound-public-key": key,
        "x-cypressbound-embed-origin": "https://cypressbound.apps.grok.bot",
        "sec-fetch-site": "same-origin",
        host: "cypressbound.apps.grok.bot",
      },
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(sameOriginConfig?.status).toBe(200);

    const widget = await readFile(path.resolve(__dirname, "../public/widget/v1/search.js"), "utf8");
    expect(widget).not.toContain("vercel.app");
    expect(widget).toContain("new URL(script.src).origin");

    const studio = await readFile(path.join(SRC, "components/m5/EmbedStudioScreen.tsx"), "utf8");
    expect(studio).toContain('studio?.role === "OWNER"');
    expect(studio).toContain("window.location.origin");
  });

  it("keeps owner-facing components free of the banned jargon", async () => {
    const files = [
      ...await walk(path.join(SRC, "components")),
      ...await walk(path.resolve(__dirname, "../public/widget")),
    ];
    const banned = ["idempotent", "formula-safe", "WCAG", "HID rapid-scan", "DRAFT PO", "CSV FIRST", "vercel.app"];
    const hits: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      for (const phrase of banned) {
        if (text.includes(phrase)) hits.push(`${path.relative(SRC, file)}: ${phrase}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
