// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

function originHeaders() {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
  };
}

async function setupPair() {
  await ensureStoreReady();
  clearTenantContext();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  if (!flagship) throw new Error("flagship missing");
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name)
     values ('user:dev', $1, 'OWNER', 'Dev Viewer')
     on conflict (user_sub, store_id) do update set role = 'OWNER'`,
    [flagship.id],
  );
  const org = await sqlOne<{ organization_id: string }>(
    `select organization_id from organization_stores where store_id = $1`,
    [flagship.id],
  );
  const branch = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ('transfer-branch','Transfer Branch','Transfer Branch','9 Transfer Rd')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
  );
  await sql(
    `insert into store_memberships (user_sub, store_id, role) values ('user:dev',$1,'OWNER')
     on conflict (user_sub, store_id) do nothing`,
    [branch!.id],
  );
  await sql(
    `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
     values ($1,$2,'Transfer Branch',false)
     on conflict (store_id) do nothing`,
    [org!.organization_id, branch!.id],
  );
  const item = await sqlOne<{ id: string }>(
    `insert into catalog_items (
       store_id, item_type, sku, isbn_13, title, author, condition_grade, qty_on_hand, retail_price_cents, cost_cents
     ) values ($1,'book_used',$2,'9780141439518','Transfer Pride','Jane Austen','VG',5,900,250)
     on conflict (store_id, sku) do update set qty_on_hand = 5, retail_price_cents = 900, cost_cents = 250
     returning id`,
    [flagship.id, "XFER-PRIDE"],
  );
  return { flagship, branch: branch!, item: item! };
}

afterEach(async () => {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  if (!flagship) return;
  await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [flagship.id]);
});

describe("inter-store transfer stock", () => {
  it("moves stock on ship and receive, copies price and cost, and stays safe to repeat", async () => {
    const { flagship, branch, item } = await setupPair();
    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const { POST: shipTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/ship/route");
    const { POST: receiveTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/receive/route");

    const created = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship.id,
        to_store_id: branch.id,
        transfer_ref: "XFER-STOCK-1",
        items: [{ catalog_item_id: item.id, qty: 2 }],
      }),
    }));
    expect(created.status).toBe(200);
    const transferId = (await created.json() as { transfer: { id: string } }).transfer.id;

    const ship = () => shipTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/ship?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: transferId }) },
    );
    expect((await ship()).status).toBe(200);
    expect((await ship()).status).toBe(200);
    clearTenantContext();
    expect((await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item.id]))?.qty_on_hand).toBe(3);

    const receive = () => receiveTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/receive?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: transferId }) },
    );
    expect((await receive()).status).toBe(200);
    expect((await receive()).status).toBe(200);
    clearTenantContext();
    const dest = await sqlOne<{ qty_on_hand: number; retail_price_cents: number; cost_cents: number; condition_grade: string }>(
      `select qty_on_hand, retail_price_cents, cost_cents, condition_grade
         from catalog_items where store_id = $1 and sku = 'XFER-PRIDE'`,
      [branch.id],
    );
    expect(dest).toMatchObject({ qty_on_hand: 2, retail_price_cents: 900, cost_cents: 250, condition_grade: "VG" });
    expect((await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item.id]))?.qty_on_hand).toBe(3);
  });

  it("rejects oversell, supports partial receive, and restores unreceived stock on cancel", async () => {
    const { flagship, branch, item } = await setupPair();
    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const { POST: shipTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/ship/route");
    const { POST: receiveTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/receive/route");
    const { POST: cancelTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/cancel/route");

    const tooMany = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship.id,
        to_store_id: branch.id,
        items: [{ catalog_item_id: item.id, qty: 9 }],
      }),
    }));
    expect(tooMany.status).toBe(409);

    const created = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship.id,
        to_store_id: branch.id,
        transfer_ref: "XFER-PARTIAL-1",
        items: [{ catalog_item_id: item.id, qty: 3 }],
      }),
    }));
    const transferId = (await created.json() as { transfer: { id: string } }).transfer.id;
    expect((await shipTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/ship?store=the-printed-page-ingram`, {
        method: "POST", headers: originHeaders(), body: "{}",
      }),
      { params: Promise.resolve({ id: transferId }) },
    )).status).toBe(200);

    clearTenantContext();
    const line = await sqlOne<{ id: string }>(`select id from inter_store_transfer_items where transfer_id = $1`, [transferId]);
    const partial = await receiveTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/receive?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ items: [{ id: line!.id, qty: 1 }] }),
      }),
      { params: Promise.resolve({ id: transferId }) },
    );
    expect(partial.status).toBe(200);
    expect(await partial.json()).toMatchObject({ ok: true, status: "IN_TRANSIT" });

    const canceled = await cancelTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/cancel?store=the-printed-page-ingram`, {
        method: "POST", headers: originHeaders(), body: "{}",
      }),
      { params: Promise.resolve({ id: transferId }) },
    );
    expect(canceled.status).toBe(200);
    expect((await cancelTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/cancel?store=the-printed-page-ingram`, {
        method: "POST", headers: originHeaders(), body: "{}",
      }),
      { params: Promise.resolve({ id: transferId }) },
    )).status).toBe(200);

    clearTenantContext();
    expect((await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item.id]))?.qty_on_hand).toBe(4);
    const dest = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and sku = 'XFER-PRIDE'`,
      [branch.id],
    );
    expect(dest?.qty_on_hand).toBeGreaterThanOrEqual(1);
  });

  it("refuses clerk ship, receive, and cancel", async () => {
    const { flagship, branch, item } = await setupPair();
    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const created = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship.id,
        to_store_id: branch.id,
        items: [{ catalog_item_id: item.id, qty: 1 }],
      }),
    }));
    const transferId = (await created.json() as { transfer: { id: string } }).transfer.id;
    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship.id]);
    const { POST: shipTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/ship/route");
    const { POST: receiveTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/receive/route");
    const { POST: cancelTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/cancel/route");
    for (const handler of [shipTransfer, receiveTransfer, cancelTransfer]) {
      const response = await handler(
        new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${transferId}/ship?store=the-printed-page-ingram`, {
          method: "POST", headers: originHeaders(), body: "{}",
        }),
        { params: Promise.resolve({ id: transferId }) },
      );
      expect(response.status).toBe(403);
    }
  });
});
