// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { isbnBoxTitleError } from "../src/lib/isbn-intake";
import { partnerErrorsForField } from "../src/lib/partner-url";

const SRC = path.resolve(__dirname, "../src");
const STORE = "the-printed-page-ingram";
const EXISTING_ISBN = "9781416591061";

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

async function createSpecial(body: Record<string, unknown>) {
  const { POST } = await import("../src/app/api/special-orders/route");
  const created = await POST(new Request(`http://127.0.0.1:43123/api/special-orders?store=${STORE}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  }));
  const payload = await created.json() as { order?: { id: string; order_number: string; status: string; po_id: string | null }; error?: string };
  return { status: created.status, ...payload };
}

async function patchSpecial(id: string, body: Record<string, unknown>) {
  const { PATCH } = await import("../src/app/api/special-orders/[id]/route");
  const response = await PATCH(new Request(`http://127.0.0.1:43123/api/special-orders/${id}?store=${STORE}`, {
    method: "PATCH",
    headers: headers(),
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
  const payload = await response.json() as { order?: { id: string; status: string; po_id: string | null; order_number: string }; error?: string };
  return { status: response.status, ...payload };
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("milestone 13 polish follow-up", () => {
  it("keeps a valid title free of the ISBN-moved error after an ISBN-box lookup", () => {
    expect(isbnBoxTitleError({
      source: "isbn",
      title: "Empire of the Summer Moon",
      catalogTitle: null,
    })).toBe("");
    expect(isbnBoxTitleError({
      source: "isbn",
      title: "Empire of the Summer Moon",
      catalogTitle: "Sample · Empire of the Summer Moon",
    })).toBe("");
    expect(isbnBoxTitleError({
      source: "title",
      title: "",
      catalogTitle: null,
    })).toBe("Enter the book title — we moved that ISBN into the ISBN box.");
    expect(isbnBoxTitleError({
      source: "isbn",
      title: EXISTING_ISBN,
      catalogTitle: null,
    })).toBe("Enter the book title — we moved that ISBN into the ISBN box.");
  });

  it("puts a bad Libro.fm link error on the Libro.fm field only", async () => {
    await restoreDevOwner();
    const { PATCH } = await import("../src/app/api/wholesale/settings/route");
    const rejected = await PATCH(new Request(`http://127.0.0.1:43123/api/wholesale/settings?store=${STORE}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        bookshop_org_url: "https://bookshop.org/shop/printedpage",
        libro_fm_url: "http://libro.fm/printedpage",
      }),
    }));
    const body = await rejected.json() as { error?: string; field?: string };
    expect(rejected.status).toBe(400);
    expect(body.field).toBe("librofm");
    expect(body.error).toBe("Partner links must start with https.");
    const placed = partnerErrorsForField(body.field, body.error || "");
    expect(placed.libro).toBe("Partner links must start with https.");
    expect(placed.bookshop).toBe("");

    const card = await readFile(path.join(SRC, "components/m13/PartnerLinksCard.tsx"), "utf8");
    expect(card).toContain("partnerErrorsForField");
    expect(card).not.toMatch(/\/https\/i/);
  });

  it("exports each special-order reference when two lines share a purchase order and ISBN", async () => {
    await restoreDevOwner();
    const first = await createSpecial({
      customer_name: "First Reader",
      customer_contact: "first@example.com",
      title: "Sample · Empire of the Summer Moon",
      isbn_13: EXISTING_ISBN,
    });
    const second = await createSpecial({
      customer_name: "Second Reader",
      customer_contact: "second@example.com",
      title: "Sample · Empire of the Summer Moon",
      isbn_13: EXISTING_ISBN,
    });
    expect(first.status, first.error).toBe(201);
    expect(second.status, second.error).toBe(201);
    const firstOrdered = await patchSpecial(first.order!.id, { action: "add_to_wholesale" });
    const secondOrdered = await patchSpecial(second.order!.id, { action: "add_to_wholesale" });
    expect(firstOrdered.status, firstOrdered.error).toBe(200);
    expect(secondOrdered.status, secondOrdered.error).toBe(200);
    expect(secondOrdered.order?.po_id).toBe(firstOrdered.order?.po_id);

    const lines = await sql<{ special_order_id: string | null }>(
      `select special_order_id from purchase_order_lines where purchase_order_id = $1 order by line_no`,
      [firstOrdered.order!.po_id],
    );
    expect(lines.map((line) => line.special_order_id).sort()).toEqual([first.order!.id, second.order!.id].sort());

    const { GET } = await import("../src/app/api/export/[kind]/route");
    const exported = await GET(new Request(`http://127.0.0.1:43123/api/export/ingram?store=${STORE}&po=${firstOrdered.order!.po_id}`, {
      headers: headers(),
    }), { params: Promise.resolve({ kind: "ingram" }) });
    const csv = await exported.text();
    expect(exported.status, csv).toBe(200);
    const rows = csv.trim().split("\n").slice(1).map((line) => line.split(","));
    const refs = rows.filter((cells) => cells[0] === EXISTING_ISBN).map((cells) => cells[10]);
    expect(refs.filter((ref) => ref === first.order!.order_number)).toHaveLength(1);
    expect(refs.filter((ref) => ref === second.order!.order_number)).toHaveLength(1);

    const migration = await readFile(path.resolve(__dirname, "../migrations/029_po_line_special_order.sql"), "utf8");
    expect(migration).toContain("special_order_id");
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
    expect(migration).toContain("REFERENCES public.special_orders (store_id, id)");
  });

  it("rejects moving a picked-up special order back to an earlier status", async () => {
    await restoreDevOwner();
    const created = await createSpecial({
      customer_name: "Picked Up Reader",
      customer_contact: "picked@example.com",
      title: "Sample · Empire of the Summer Moon",
      isbn_13: EXISTING_ISBN,
    });
    expect(created.status, created.error).toBe(201);
    const id = created.order!.id;
    expect((await patchSpecial(id, { action: "add_to_wholesale" })).status).toBe(200);
    expect((await patchSpecial(id, { action: "mark_arrived" })).status).toBe(200);
    expect((await patchSpecial(id, { action: "notify" })).status).toBe(200);
    expect((await patchSpecial(id, { action: "picked_up" })).order?.status).toBe("PICKED_UP");

    for (const status of ["REQUESTED", "ORDERED", "ARRIVED", "READY_FOR_PICKUP", "CANCELLED"]) {
      const rejected = await patchSpecial(id, { status });
      expect(rejected.status).toBe(400);
      expect(rejected.error).toBe("A picked-up order stays picked up.");
    }
    const still = await sqlOne<{ status: string }>(`select status from special_orders where id = $1`, [id]);
    expect(still?.status).toBe("PICKED_UP");
  });

  it("keeps purchase-order quantity headers from wrapping mid-word on a narrow screen", async () => {
    const orders = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(orders).toContain('title="Ordered"');
    expect(orders).toContain('aria-label="Ordered"');
    expect(orders).toContain("Ord.");
    expect(orders).toContain('title="Received"');
    expect(orders).toContain('aria-label="Received"');
    expect(orders).toContain("Rcvd.");
    const css = await readFile(path.join(SRC, "app/globals.css"), "utf8");
    expect(css).toContain(".po-line-table th, .po-line-table td { white-space: nowrap; }");
  });
});
