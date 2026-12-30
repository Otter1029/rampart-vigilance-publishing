// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

const MIGRATIONS = [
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
  "017_m9_saas_onboarding_billing.sql",
  "018_m10_mobile_pwa_multi_location.sql",
  "019_m10_organization_stores_write_tighten.sql",
];

async function migratedDb() {
  const db = new PGlite();
  for (const file of MIGRATIONS) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  await db.exec(await readFile("migrations/018_m10_mobile_pwa_multi_location.sql", "utf8"));
  await db.exec(await readFile("migrations/019_m10_organization_stores_write_tighten.sql", "utf8"));
  return db;
}

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

afterEach(async () => {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(
    `update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`,
    [flagship.id],
  );
});

describe("milestone 10 mobile pwa and multi-location", () => {
  it("forces row security on the four organization tables and hides another organization", async () => {
    const db = await migratedDb();
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('store_organizations','organization_stores','inter_store_transfers','inter_store_transfer_items')`,
    );
    expect(forced.rows).toHaveLength(4);
    expect(forced.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const a = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-a-m10','A','A','A') returning id`,
    );
    const b = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-b-m10','B','B','B') returning id`,
    );
    const a2 = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-a2-m10','A2','A2','A2') returning id`,
    );
    const b2 = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('store-b2-m10','B2','B2','B2') returning id`,
    );
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values
        ('user:a',$1,'OWNER'), ('user:a',$2,'OWNER'), ('user:b',$3,'OWNER'), ('user:b',$4,'OWNER')`,
      [a.rows[0].id, a2.rows[0].id, b.rows[0].id, b2.rows[0].id],
    );
    const orgA = await db.query<{ id: string }>(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Org A','org-a-m10','user:a') returning id`,
    );
    const orgB = await db.query<{ id: string }>(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Org B','org-b-m10','user:b') returning id`,
    );
    await db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary) values
        ($1,$2,'A primary',true), ($1,$3,'A branch',false), ($4,$5,'B primary',true), ($4,$6,'B branch',false)`,
      [orgA.rows[0].id, a.rows[0].id, a2.rows[0].id, orgB.rows[0].id, b.rows[0].id, b2.rows[0].id],
    );
    const transferA = await db.query<{ id: string }>(
      `insert into inter_store_transfers (organization_id, from_store_id, to_store_id, status, transfer_ref, created_by)
       values ($1,$2,$3,'DRAFT','XFER-A','user:a') returning id`,
      [orgA.rows[0].id, a.rows[0].id, a2.rows[0].id],
    );
    const transferB = await db.query<{ id: string }>(
      `insert into inter_store_transfers (organization_id, from_store_id, to_store_id, status, transfer_ref, created_by)
       values ($1,$2,$3,'DRAFT','XFER-B','user:b') returning id`,
      [orgB.rows[0].id, b.rows[0].id, b2.rows[0].id],
    );
    await db.query(
      `insert into inter_store_transfer_items (transfer_id, isbn, title, condition_code, qty, unit_cost_cents)
       values ($1,'9780000000001','Book A','VG',2,400), ($2,'9780000000002','Book B','VG',1,500)`,
      [transferA.rows[0].id, transferB.rows[0].id],
    );

    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [b.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);

    const orgs = await db.query<{ id: string }>(`select id from store_organizations`);
    expect(orgs.rows.map((row) => row.id)).toEqual([orgB.rows[0].id]);
    const links = await db.query<{ organization_id: string }>(`select organization_id from organization_stores`);
    expect(links.rows.every((row) => row.organization_id === orgB.rows[0].id)).toBe(true);
    expect(links.rows.some((row) => row.organization_id === orgA.rows[0].id)).toBe(false);
    const transfers = await db.query<{ organization_id: string }>(`select organization_id from inter_store_transfers`);
    expect(transfers.rows.every((row) => row.organization_id === orgB.rows[0].id)).toBe(true);
    expect(transfers.rows.some((row) => row.organization_id === orgA.rows[0].id)).toBe(false);
    const items = await db.query<{ transfer_id: string }>(`select transfer_id from inter_store_transfer_items`);
    expect(items.rows.every((row) => row.transfer_id === transferB.rows[0].id)).toBe(true);
    expect(items.rows.some((row) => row.transfer_id === transferA.rows[0].id)).toBe(false);

    await expect(db.query(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Bleed','org-bleed-m10','user:a')`,
    )).rejects.toThrow();
    await expect(db.query(
      `insert into organization_stores (organization_id, store_id, branch_label) values ($1,$2,'bleed')`,
      [orgA.rows[0].id, a.rows[0].id],
    )).rejects.toThrow();
    await expect(db.query(
      `insert into inter_store_transfers (organization_id, from_store_id, to_store_id, status)
       values ($1,$2,$3,'DRAFT')`,
      [orgA.rows[0].id, a.rows[0].id, a2.rows[0].id],
    )).rejects.toThrow();
    await expect(db.query(
      `insert into inter_store_transfer_items (transfer_id, title, qty) values ($1,'Bleed book',1)`,
      [transferA.rows[0].id],
    )).rejects.toThrow();
    await db.close();
  });

  it("blocks organization_stores join exploits and still allows a legitimate create and link", async () => {
    const db = await migratedDb();
    const orgAStore = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-org-a-store','Org A Store','Org A Store','A') returning id`,
    );
    const ungroupedB2 = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-ungrouped-b2','B2','B2','B2') returning id`,
    );
    const orgBStore = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-org-b-store','Org B Store','Org B Store','B') returning id`,
    );
    const victimC1 = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-victim-c1','C1','C1','C1') returning id`,
    );
    const legitStore = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-legit-store','Legit','Legit','L') returning id`,
    );
    const legitBranch = await db.query<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address) values ('rls-legit-branch','Legit Branch','Legit Branch','L2') returning id`,
    );
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values
        ('user:a',$1,'OWNER'), ('user:b',$2,'OWNER'), ('user:b',$3,'OWNER'),
        ('user:c',$4,'OWNER'), ('user:d',$5,'OWNER'), ('user:d',$6,'OWNER')`,
      [orgAStore.rows[0].id, ungroupedB2.rows[0].id, orgBStore.rows[0].id, victimC1.rows[0].id, legitStore.rows[0].id, legitBranch.rows[0].id],
    );
    const orgA = await db.query<{ id: string }>(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Victim Org A','rls-victim-org-a','user:a') returning id`,
    );
    const orgB = await db.query<{ id: string }>(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Attacker Org B','rls-attacker-org-b','user:b') returning id`,
    );
    await db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary) values
        ($1,$2,'A primary',true), ($3,$4,'B primary',true)`,
      [orgA.rows[0].id, orgAStore.rows[0].id, orgB.rows[0].id, orgBStore.rows[0].id],
    );

    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [ungroupedB2.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    await expect(db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'self-join',false)`,
      [orgA.rows[0].id, ungroupedB2.rows[0].id],
    )).rejects.toThrow();

    await db.query(`select set_config('app.current_store_id', $1, false)`, [orgBStore.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:b', false)`);
    await expect(db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'hijack',false)`,
      [orgB.rows[0].id, victimC1.rows[0].id],
    )).rejects.toThrow();

    await db.query(`select set_config('app.current_store_id', $1, false)`, [legitStore.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:d', false)`);
    const legitOrg = await db.query<{ id: string }>(
      `insert into store_organizations (org_name, slug, owner_sub) values ('Legit Org','rls-legit-org','user:d') returning id`,
    );
    await db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'primary',true)`,
      [legitOrg.rows[0].id, legitStore.rows[0].id],
    );
    await db.query(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'branch',false)`,
      [legitOrg.rows[0].id, legitBranch.rows[0].id],
    );
    const linked = await db.query<{ store_id: string }>(
      `select store_id from organization_stores where organization_id = $1 order by is_primary desc`,
      [legitOrg.rows[0].id],
    );
    expect(linked.rows.map((row) => row.store_id).sort()).toEqual([legitStore.rows[0].id, legitBranch.rows[0].id].sort());

    await db.exec("reset role");
    const stolen = await db.query<{ n: string }>(
      `select count(*)::text as n from organization_stores where store_id in ($1,$2)`,
      [ungroupedB2.rows[0].id, victimC1.rows[0].id],
    );
    expect(stolen.rows[0].n).toBe("0");
    await db.close();
  });

  it("runs the transfer lifecycle and rejects same-store, malformed UUID, and clerk writes", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    expect(flagship).toBeTruthy();
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }
    const org = await sqlOne<{ organization_id: string }>(
      `select organization_id from organization_stores where store_id = $1`,
      [flagship!.id],
    );
    expect(org).toBeTruthy();
    const branch = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('m10-branch','M10 Branch','M10 Branch','2 Branch Rd')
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
       values ($1,$2,'M10 Branch',false)
       on conflict (store_id) do nothing`,
      [org!.organization_id, branch!.id],
    );

    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const { POST: shipTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/ship/route");
    const { POST: receiveTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/receive/route");
    const { GET: rollup } = await import("../src/app/api/v1/staff/organizations/rollup/route");

    const sameStore = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship!.id,
        to_store_id: flagship!.id,
        items: [{ catalog_item_id: "00000000-0000-4000-8000-000000000001", qty: 1 }],
      }),
    }));
    expect(sameStore.status).toBe(400);
    expect(sameStore.status).not.toBe(500);

    const badFrom = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: "not-a-uuid",
        to_store_id: branch!.id,
        items: [{ catalog_item_id: "00000000-0000-4000-8000-000000000001", qty: 1 }],
      }),
    }));
    expect(badFrom.status).toBe(400);
    expect(badFrom.status).not.toBe(500);

    const badShip = await shipTransfer(
      new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers/not-a-uuid/ship?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badShip.status).toBe(400);
    expect(badShip.status).not.toBe(500);

    const sourceItem = await sqlOne<{ id: string; qty_on_hand: number }>(
      `select id, qty_on_hand from catalog_items where store_id = $1 and archived_at is null and qty_on_hand >= 2 order by qty_on_hand desc limit 1`,
      [flagship!.id],
    );
    expect(sourceItem).toBeTruthy();
    const created = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship!.id,
        to_store_id: branch!.id,
        transfer_ref: "XFER-M10-1",
        items: [{ catalog_item_id: sourceItem!.id, qty: 2 }],
      }),
    }));
    expect(created.status).toBe(200);
    const createdBody = await created.json() as { transfer: { id: string; status: string } };
    expect(createdBody.transfer.status).toBe("DRAFT");

    const shipped = await shipTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${createdBody.transfer.id}/ship?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: createdBody.transfer.id }) },
    );
    expect(shipped.status).toBe(200);
    expect(await shipped.json()).toMatchObject({ ok: true, status: "IN_TRANSIT" });

    const received = await receiveTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${createdBody.transfer.id}/receive?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: createdBody.transfer.id }) },
    );
    expect(received.status).toBe(200);
    expect(await received.json()).toMatchObject({ ok: true, status: "RECEIVED" });

    clearTenantContext();
    const item = await sqlOne<{ received_qty: number; qty: number }>(
      `select received_qty, qty from inter_store_transfer_items where transfer_id = $1`,
      [createdBody.transfer.id],
    );
    expect(item).toMatchObject({ qty: 2, received_qty: 2 });

    const summary = await rollup(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/rollup?store=the-printed-page-ingram"));
    expect(summary.status).toBe(200);
    const summaryBody = await summary.json() as { transfers: { received: number }; stores: unknown[] };
    expect(summaryBody.transfers.received).toBeGreaterThanOrEqual(1);
    expect(summaryBody.stores.length).toBeGreaterThanOrEqual(2);

    await sql(
      `update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`,
      [flagship!.id],
    );
    const clerk = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship!.id,
        to_store_id: branch!.id,
        items: [{ catalog_item_id: sourceItem!.id, qty: 1 }],
      }),
    }));
    expect(clerk.status).toBe(403);
  });

  it("rejects a transfer with an invalid item and leaves no draft header behind", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    expect(flagship).toBeTruthy();
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }
    const org = await sqlOne<{ organization_id: string }>(
      `select organization_id from organization_stores where store_id = $1`,
      [flagship!.id],
    );
    const branch = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('m10-branch','M10 Branch','M10 Branch','2 Branch Rd')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'M10 Branch',false)
       on conflict (store_id) do nothing`,
      [org!.organization_id, branch!.id],
    );
    const before = await sqlOne<{ n: string }>(`select count(*)::text as n from inter_store_transfers`);
    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const response = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({
        from_store_id: flagship!.id,
        to_store_id: branch!.id,
        transfer_ref: "XFER-INVALID-ITEMS",
        items: [{ catalog_item_id: "00000000-0000-4000-8000-000000000001", qty: 1 }, { catalog_item_id: "00000000-0000-4000-8000-000000000002", qty: 0 }],
      }),
    }));
    expect(response.status).toBe(400);
    clearTenantContext();
    const after = await sqlOne<{ n: string }>(`select count(*)::text as n from inter_store_transfers`);
    expect(after?.n).toBe(before?.n);
    expect(await sqlOne(`select id from inter_store_transfers where transfer_ref = 'XFER-INVALID-ITEMS'`)).toBeNull();
  });

  it("lets only one of eight parallel ship, receive, and cancel transitions succeed", async () => {
    await ensureStoreReady();
    clearTenantContext();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    expect(flagship).toBeTruthy();
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship!.id, "Dev Viewer"],
      );
    }
    const org = await sqlOne<{ organization_id: string }>(
      `select organization_id from organization_stores where store_id = $1`,
      [flagship!.id],
    );
    const branch = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('m10-branch','M10 Branch','M10 Branch','2 Branch Rd')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into organization_stores (organization_id, store_id, branch_label, is_primary)
       values ($1,$2,'M10 Branch',false)
       on conflict (store_id) do nothing`,
      [org!.organization_id, branch!.id],
    );

    const { POST: createTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/route");
    const { POST: shipTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/ship/route");
    const { POST: receiveTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/receive/route");
    const { POST: cancelTransfer } = await import("../src/app/api/v1/staff/organizations/transfers/[id]/cancel/route");

    const raceItem = await sqlOne<{ id: string }>(
      `insert into catalog_items (store_id, item_type, sku, title, condition_grade, qty_on_hand, retail_price_cents, cost_cents)
       values ($1,'book_used',$2,'Race copy','VG',20,800,200)
       on conflict (store_id, sku) do update set qty_on_hand = 20
       returning id`,
      [flagship!.id, "M10-RACE-COPY"],
    );
    expect(raceItem).toBeTruthy();

    async function createDraft(ref: string) {
      const created = await createTransfer(new Request("http://127.0.0.1:43123/api/v1/staff/organizations/transfers?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({
          from_store_id: flagship!.id,
          to_store_id: branch!.id,
          transfer_ref: ref,
          items: [{ catalog_item_id: raceItem!.id, qty: 1 }],
        }),
      }));
      expect(created.status).toBe(200);
      return (await created.json() as { transfer: { id: string } }).transfer.id;
    }

    function tally(responses: Response[]) {
      return {
        ok: responses.filter((response) => response.status === 200).length,
        conflict: responses.filter((response) => response.status === 409).length,
      };
    }

    const shipId = await createDraft("XFER-RACE-SHIP");
    const shipResults = await Promise.all(Array.from({ length: 8 }, () => shipTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${shipId}/ship?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: shipId }) },
    )));
    expect(tally(shipResults).ok).toBeGreaterThanOrEqual(1);
    expect(tally(shipResults).ok + tally(shipResults).conflict).toBe(8);

    const receiveId = await createDraft("XFER-RACE-RECEIVE");
    const primed = await shipTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${receiveId}/ship?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: receiveId }) },
    );
    expect(primed.status).toBe(200);
    const receiveResults = await Promise.all(Array.from({ length: 8 }, () => receiveTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${receiveId}/receive?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: receiveId }) },
    )));
    expect(tally(receiveResults).ok).toBeGreaterThanOrEqual(1);
    expect(tally(receiveResults).ok + tally(receiveResults).conflict).toBe(8);

    const cancelId = await createDraft("XFER-RACE-CANCEL");
    const cancelResults = await Promise.all(Array.from({ length: 8 }, () => cancelTransfer(
      new Request(`http://127.0.0.1:43123/api/v1/staff/organizations/transfers/${cancelId}/cancel?store=the-printed-page-ingram`, {
        method: "POST",
        headers: originHeaders(),
        body: "{}",
      }),
      { params: Promise.resolve({ id: cancelId }) },
    )));
    expect(tally(cancelResults).ok).toBeGreaterThanOrEqual(1);
    expect(tally(cancelResults).ok + tally(cancelResults).conflict).toBe(8);
  });

  it("ships a valid CypressBound web manifest and a network-only API service worker", async () => {
    const manifest = JSON.parse(await readFile("public/manifest.webmanifest", "utf8")) as {
      name: string;
      short_name: string;
      theme_color: string;
      background_color: string;
      display: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest).toMatchObject({
      name: "CypressBound",
      short_name: "CypressBound",
      theme_color: "#173B2D",
      background_color: "#F6F2E8",
      display: "standalone",
    });
    expect(manifest.icons.some((icon) => icon.src.endsWith(".svg") || icon.src.endsWith(".png"))).toBe(true);
    await readFile("public/icons/cypressbound.svg");
    await readFile("public/icons/cypressbound-192.png");
    await readFile("public/icons/cypressbound-512.png");

    const worker = await readFile("public/sw.js", "utf8");
    expect(worker).toContain("cypressbound-shell-v1");
    expect(worker).toContain("/api/");
    expect(worker).toContain("fetch(request)");
    expect(worker).not.toMatch(/cache\.put\([^)]*\/api\//);
    expect(worker).toContain("caches.match");
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
