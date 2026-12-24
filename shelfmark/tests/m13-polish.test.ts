// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { exportedCellsAreSafe } from "../src/lib/export-validate";
import { purchaseOrderStatusLabel, specialOrderActions } from "../src/lib/order-labels";
import { partnerUrlError } from "../src/lib/partner-url";
import { completeIsbnEntry } from "../src/lib/isbn";
import { isbnOnlyValue } from "../src/lib/special-orders";

const SRC = path.resolve(__dirname, "../src");
const STORE = "the-printed-page-ingram";
const EXISTING_ISBN = "9781416591061";
const UNKNOWN_ISBN = "9780143127741";
const ISBN_TITLE_MESSAGE = "Enter the book title — we moved that ISBN into the ISBN box.";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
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

async function createSpecial(body: Record<string, unknown>) {
  const { POST } = await import("../src/app/api/special-orders/route");
  const created = await POST(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  }));
  const payload = await created.json() as { order?: { id: string; title: string; isbn_13: string | null; order_number: string; status: string }; error?: string };
  return { status: created.status, ...payload };
}

async function patchSpecial(id: string, action: string) {
  const { PATCH } = await import("../src/app/api/special-orders/[id]/route");
  const response = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${id}?store=${STORE}`, {
    method: "PATCH",
    headers: headers(),
    body: JSON.stringify({ action }),
  }), { params: Promise.resolve({ id }) });
  const payload = await response.json() as { order?: { id: string; status: string; po_id: string | null; order_number: string }; error?: string };
  return { status: response.status, ...payload };
}

function csvCells(line: string) {
  return line.split(",");
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("milestone 13 polish regressions", () => {
  it("exports Special_Order_Ref and prices for special-order wholesale lines", async () => {
    await restoreDevOwner();
    const created = await createSpecial({
      customer_name: "Export Reader",
      customer_contact: "export@example.com",
      title: "Sample · Empire of the Summer Moon",
      isbn_13: EXISTING_ISBN,
      qty: 1,
    });
    expect(created.status, created.error).toBe(201);
    const ordered = await patchSpecial(created.order!.id, "add_to_wholesale");
    expect(ordered.status, ordered.error).toBe(200);
    expect(ordered.order?.po_id).toBeTruthy();

    const storeId = await flagshipId();
    await sql(
      `update purchase_order_lines
          set unit_list_cents = null, est_wholesale_cents = null
        where store_id = $1 and purchase_order_id = $2`,
      [storeId, ordered.order!.po_id],
    );

    const { GET } = await import("../src/app/api/export/[kind]/route");
    const exported = await GET(new Request(`http://127.0.0.1:43123/api/export/ingram?store=${STORE}&po=${ordered.order!.po_id}`, {
      headers: headers(),
    }), { params: Promise.resolve({ kind: "ingram" }) });
    const csv = await exported.text();
    expect(exported.status, csv).toBe(200);
    expect(csv).toContain("Special_Order_Ref");
    expect(csv).toContain("Unit_List_Cents");
    expect(csv).toContain("Est_Wholesale_Cents");
    const row = csv.trim().split("\n")[1] ?? "";
    const cells = csvCells(row);
    expect(cells[0]).toBe(EXISTING_ISBN);
    expect(cells[7]).toBe("1899");
    expect(cells[8]).toBe("1139");
    expect(cells[10]).toBe(created.order!.order_number);
    expect(cells[10]).toMatch(/^SO-\d{4}$/);
    expect(exportedCellsAreSafe(csv)).toBe(true);

    await sql(`update special_orders set order_number = $2 where id = $1`, [created.order!.id, "=SO-EVIL"]);
    const unsafe = await GET(new Request(`http://127.0.0.1:43123/api/export/ingram?store=${STORE}&po=${ordered.order!.po_id}`, {
      headers: headers(),
    }), { params: Promise.resolve({ kind: "ingram" }) });
    const unsafeCsv = await unsafe.text();
    expect(unsafe.status).toBe(200);
    expect(unsafeCsv).toContain("'=SO-EVIL");
    expect(unsafeCsv).not.toMatch(/(^|,)=SO-EVIL/m);
    expect(exportedCellsAreSafe(unsafeCsv)).toBe(true);
  });

  it("gates special-order actions for every status and rejects invalid transitions", async () => {
    expect(specialOrderActions("REQUESTED")).toEqual({
      addToWholesale: true, markArrived: true, notify: false, pickedUp: false, cancel: true,
    });
    expect(specialOrderActions("ORDERED")).toEqual({
      addToWholesale: false, markArrived: true, notify: false, pickedUp: false, cancel: true,
    });
    expect(specialOrderActions("ARRIVED")).toEqual({
      addToWholesale: false, markArrived: false, notify: true, pickedUp: false, cancel: true,
    });
    expect(specialOrderActions("READY_FOR_PICKUP")).toEqual({
      addToWholesale: false, markArrived: false, notify: false, pickedUp: true, cancel: true,
    });
    expect(specialOrderActions("PICKED_UP")).toEqual({
      addToWholesale: false, markArrived: false, notify: false, pickedUp: false, cancel: false,
    });
    expect(specialOrderActions("CANCELLED")).toEqual({
      addToWholesale: false, markArrived: false, notify: false, pickedUp: false, cancel: false,
    });

    const panel = await readFile(path.join(SRC, "components/orders/SpecialOrdersPanel.tsx"), "utf8");
    expect(panel).toContain("specialOrderActions");
    expect(panel).toContain("actions.addToWholesale");
    expect(panel).toContain("actions.markArrived");
    expect(panel).toContain("actions.notify");
    expect(panel).toContain("actions.pickedUp");

    await restoreDevOwner();
    const created = await createSpecial({
      customer_name: "Gate Reader",
      customer_contact: "gate@example.com",
      title: "Gate book",
      isbn_13: EXISTING_ISBN,
    });
    expect(created.status, created.error).toBe(201);
    const id = created.order!.id;

    const earlyNotify = await patchSpecial(id, "notify");
    expect(earlyNotify.status).toBe(400);
    const earlyPickup = await patchSpecial(id, "picked_up");
    expect(earlyPickup.status).toBe(400);

    const ordered = await patchSpecial(id, "add_to_wholesale");
    expect(ordered.status, ordered.error).toBe(200);
    const again = await patchSpecial(id, "add_to_wholesale");
    expect(again.status).toBe(400);
    const orderedNotify = await patchSpecial(id, "notify");
    expect(orderedNotify.status).toBe(400);

    const arrived = await patchSpecial(id, "mark_arrived");
    expect(arrived.status, arrived.error).toBe(200);
    const arrivedWholesale = await patchSpecial(id, "add_to_wholesale");
    expect(arrivedWholesale.status).toBe(400);
    const arrivedPickup = await patchSpecial(id, "picked_up");
    expect(arrivedPickup.status).toBe(400);

    const notified = await patchSpecial(id, "notify");
    expect(notified.status, notified.error).toBe(200);
    const readyArrived = await patchSpecial(id, "mark_arrived");
    expect(readyArrived.status).toBe(400);
    const readyWholesale = await patchSpecial(id, "add_to_wholesale");
    expect(readyWholesale.status).toBe(400);

    const picked = await patchSpecial(id, "picked_up");
    expect(picked.status, picked.error).toBe(200);
    expect((await patchSpecial(id, "add_to_wholesale")).status).toBe(400);
    expect((await patchSpecial(id, "mark_arrived")).status).toBe(400);
    expect((await patchSpecial(id, "notify")).status).toBe(400);

    const cancelledCreate = await createSpecial({
      customer_name: "Cancel Gate",
      customer_contact: "cancel-gate@example.com",
      title: "Cancel book",
    });
    const cancelled = await patchSpecial(cancelledCreate.order!.id, "cancel");
    expect(cancelled.status).toBe(200);
    expect((await patchSpecial(cancelledCreate.order!.id, "add_to_wholesale")).status).toBe(400);
    expect((await patchSpecial(cancelledCreate.order!.id, "mark_arrived")).status).toBe(400);
    expect((await patchSpecial(cancelledCreate.order!.id, "notify")).status).toBe(400);
    expect((await patchSpecial(cancelledCreate.order!.id, "picked_up")).status).toBe(400);
  });

  it("never saves a raw ISBN as the special-order title", async () => {
    expect(isbnOnlyValue(UNKNOWN_ISBN)).toBe(UNKNOWN_ISBN);
    expect(isbnOnlyValue("978-0-14-312774-1")).toBe(UNKNOWN_ISBN);
    expect(isbnOnlyValue("0143127748")).toBe(UNKNOWN_ISBN);
    expect(completeIsbnEntry("9781416591")).toBeNull();
    expect(completeIsbnEntry(EXISTING_ISBN)?.kind).toBe("isbn13");
    expect(completeIsbnEntry("978-1-4165-9106-1")?.kind).toBe("isbn13");

    await restoreDevOwner();
    const catalogHit = await createSpecial({
      customer_name: "ISBN Reader",
      customer_contact: "isbn@example.com",
      title: EXISTING_ISBN,
    });
    expect(catalogHit.status, catalogHit.error).toBe(201);
    expect(catalogHit.order?.isbn_13).toBe(EXISTING_ISBN);
    expect(catalogHit.order?.title).not.toBe(EXISTING_ISBN);
    expect(catalogHit.order?.title).toMatch(/Empire of the Summer Moon/);
    const saved = await sqlOne<{ title: string; isbn_13: string | null }>(
      `select title, isbn_13 from special_orders where id = $1`,
      [catalogHit.order!.id],
    );
    expect(saved?.title).not.toMatch(/^\d{10,13}$/);
    expect(saved?.isbn_13).toBe(EXISTING_ISBN);

    const hyphenated = await createSpecial({
      customer_name: "Hyphen Reader",
      customer_contact: "hyphen@example.com",
      title: "A real title",
      isbn_13: "978-1-4165-9106-1",
    });
    expect(hyphenated.status, hyphenated.error).toBe(201);
    expect(hyphenated.order?.isbn_13).toBe(EXISTING_ISBN);
    expect(hyphenated.order?.title).toBe("A real title");

    const before = await sqlOne<{ n: string }>(`select count(*)::text as n from special_orders where title = $1`, [UNKNOWN_ISBN]);
    const rejected = await createSpecial({
      customer_name: "Unknown ISBN",
      customer_contact: "unknown@example.com",
      title: UNKNOWN_ISBN,
    });
    expect(rejected.status).toBe(400);
    expect(rejected.error).toBe(ISBN_TITLE_MESSAGE);
    const after = await sqlOne<{ n: string }>(`select count(*)::text as n from special_orders where title = $1 or isbn_13 = $1`, [UNKNOWN_ISBN]);
    expect(after?.n).toBe(before?.n ?? "0");

    const { GET } = await import("../src/app/api/special-orders/lookup/route");
    const found = await GET(new Request(`http://127.0.0.1:43123/api/special-orders/lookup?store=${STORE}&isbn=${EXISTING_ISBN}`, {
      headers: headers(),
    }));
    const foundBody = await found.json() as { isbn_13: string; title: string | null };
    expect(found.status).toBe(200);
    expect(foundBody.isbn_13).toBe(EXISTING_ISBN);
    expect(foundBody.title).toMatch(/Empire of the Summer Moon/);

    const missing = await GET(new Request(`http://127.0.0.1:43123/api/special-orders/lookup?store=${STORE}&isbn=978-0-14-312774-1`, {
      headers: headers(),
    }));
    const missingBody = await missing.json() as { isbn_13: string; title: string | null };
    expect(missing.status).toBe(200);
    expect(missingBody.isbn_13).toBe(UNKNOWN_ISBN);
    expect(missingBody.title).toBeNull();

    const panel = await readFile(path.join(SRC, "components/orders/SpecialOrdersPanel.tsx"), "utf8");
    const intake = await readFile(path.join(SRC, "lib/isbn-intake.ts"), "utf8");
    expect(panel).toContain("Book title");
    expect(panel).toContain("ISBN (optional)");
    expect(intake).toContain(ISBN_TITLE_MESSAGE);
    expect(panel).toContain("isbnBoxTitleError");
    expect(panel).toContain("finishedIsbn13");
    expect(panel).toContain("completeIsbnEntry");
    expect(panel).not.toContain("Book ISBN or title");
    expect(panel).not.toMatch(/\\d\{9\}/);
  });

  it("shows loading states, Title Case purchase-order labels, and inline partner-link errors", async () => {
    expect(purchaseOrderStatusLabel("DRAFT")).toBe("Draft");
    expect(purchaseOrderStatusLabel("SUBMITTED")).toBe("Submitted");
    expect(purchaseOrderStatusLabel("PARTIALLY_RECEIVED")).toBe("Partially Received");
    expect(purchaseOrderStatusLabel("RECEIVED")).toBe("Received");
    expect(purchaseOrderStatusLabel("CANCELLED")).toBe("Cancelled");

    const special = await readFile(path.join(SRC, "components/orders/SpecialOrdersPanel.tsx"), "utf8");
    expect(special).toContain("Loading special orders");
    expect(special).toMatch(/!loading && orders\.length === 0/);
    expect(special).toContain("setLoading(true)");

    const orders = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(orders).toContain("Loading wholesale orders");
    expect(orders).toContain("purchaseOrderStatusLabel");
    expect(orders).not.toContain('order.status.replaceAll("_", " ")');
    expect(orders).toContain("po-detail-status");

    const receiving = await readFile(path.join(SRC, "components/orders/WholesaleReceivingPanel.tsx"), "utf8");
    expect(receiving).toContain("Loading wholesale orders");
    expect(receiving).toContain("purchaseOrderStatusLabel");
    expect(receiving).not.toContain('order.status.replaceAll("_", " ")');

    const partners = await readFile(path.join(SRC, "components/m13/PartnerLinksCard.tsx"), "utf8");
    expect(partners).toContain("field-invalid");
    expect(partners).toContain("field-error");
    expect(partners).toContain("partnerUrlError");
    expect(partnerUrlError("http://bookshop.org/shop/printed", "bookshop.org")).toBe("Partner links must start with https.");
    expect(partnerUrlError("http://libro.fm/printed", "libro.fm")).toBe("Partner links must start with https.");
    expect(partnerUrlError("https://bookshop.org/shop/printedpage", "bookshop.org")).toBe("");

    const css = await readFile(path.join(SRC, "app/globals.css"), "utf8");
    expect(css).toContain(".field-invalid");
    expect(css).toContain(".field-error");
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
