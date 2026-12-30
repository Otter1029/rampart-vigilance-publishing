// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { signAccessToken } from "../src/lib/api-auth";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { signCloverPayload } from "../src/lib/payments/clover-adapter";
import { clearTenantContext } from "../src/lib/tenant-context";

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function resetRole() {
  await sql(`reset role`).catch(() => undefined);
}

async function asAppRole<T>(fn: () => Promise<T>): Promise<T> {
  await sql(`set role cypressbound_app`);
  try {
    const role = await sqlOne<{ current_user: string }>(`select current_user`);
    expect(role?.current_user).toBe("cypressbound_app");
    return await fn();
  } finally {
    await resetRole();
  }
}

async function ensureDevOwner() {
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
  return flagship!;
}

async function makeStore(slug: string, name: string, ownerSub: string) {
  const store = await sqlOne<{ id: string }>(
    `insert into stores (slug, display_name, legal_entity_name, address)
     values ($1,$2,$2,'1 Main Street')
     on conflict (slug) do update set display_name = excluded.display_name
     returning id`,
    [slug, name],
  );
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name)
     values ($1,$2,'OWNER',$3)
     on conflict (user_sub, store_id) do update set role = 'OWNER'`,
    [ownerSub, store!.id, name],
  );
  return store!;
}

afterEach(async () => {
  clearTenantContext();
  await resetRole();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (flagship) {
    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", flagship.id, "Dev Viewer"],
    );
    await sql(`delete from store_staff_pins where store_id = $1`, [flagship.id]);
    await sql(`delete from store_clover_devices where store_id = $1`, [flagship.id]);
    await sql(`delete from store_clover_merchants where store_id = $1`, [flagship.id]);
  }
  await sql(`delete from account_deletion_requests where store_id in (select id from stores where slug like 'p1-%')`);
  await sql(`delete from stores where slug like 'p1-%'`);
  delete process.env.CLOVER_WEBHOOK_SECRET;
  delete process.env.CLOVER_LIVE_NETWORK;
});

describe("M12 P1 merchant ownership and account deletion", () => {
  it("forces row security on Clover merchant ownership", async () => {
    await ensureDevOwner();
    const forced = await sqlOne<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relrowsecurity, c.relforcerowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'store_clover_merchants'`,
    );
    expect(forced).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    expect(await sqlOne<{ ok: boolean }>(
      `select has_function_privilege('cypressbound_app', 'app_private.claim_clover_merchant(uuid,text)', 'execute') as ok`,
    )).toEqual({ ok: true });
    expect(await sqlOne<{ ok: boolean }>(
      `select has_function_privilege('cypressbound_app', 'app_private.execute_account_deletion(text,uuid)', 'execute') as ok`,
    )).toEqual({ ok: true });
    const publicGrant = await sqlOne<{ n: string }>(
      `select count(*)::text as n
         from information_schema.routine_privileges
        where routine_schema = 'app_private'
          and routine_name in ('claim_clover_merchant','execute_account_deletion','clover_webhook_target')
          and grantee = 'PUBLIC'`,
    );
    expect(Number(publicGrant?.n ?? 0)).toBe(0);
  });

  it("rejects a stolen Clover merchant, routes the webhook to the owning store, and fails closed", async () => {
    const flagship = await ensureDevOwner();
    const storeB = await makeStore("p1-store-b", "Store B", "user:store-b");
    const storeC = await makeStore("p1-store-c", "Store C", "user:dev");
    const tokenB = await signAccessToken("user:store-b", "sid-store-b");
    const { POST: saveClover } = await import("../src/app/api/v1/staff/payments/clover/route");
    const { POST: cloverWebhook } = await import("../src/app/api/v1/webhooks/clover/route");

    const savedB = await saveClover(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokenB}`,
        "x-store-id": storeB.id,
      },
      body: JSON.stringify({
        action: "save",
        device_label: "Store B display",
        merchant_id: "MERCH-B",
        device_serial: "SN-B-1",
        api_token: "clv_store_b_token",
        environment: "SANDBOX",
      }),
    }));
    expect(savedB.status).toBe(200);

    await asAppRole(async () => {
      const stolen = await saveClover(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders({ "x-store-id": storeC.id }),
        body: JSON.stringify({
          action: "save",
          device_label: "Store C display",
          merchant_id: "MERCH-B",
          device_serial: "SN-C-1",
          api_token: "clv_store_c_token",
          environment: "SANDBOX",
        }),
      }));
      expect(stolen.status).toBe(409);
      const stolenBody = await stolen.json() as { error?: string };
      expect(stolenBody.error).toBe("That Clover merchant is already paired to another store.");
      expect(JSON.stringify(stolenBody)).not.toContain(storeB.id);
      expect(JSON.stringify(stolenBody)).not.toContain("Store B");
    });

    const stolenDevices = await sql<{ id: string }>(
      `select id from store_clover_devices where store_id = $1`,
      [storeC.id],
    );
    expect(stolenDevices).toHaveLength(0);

    await sql(
      `insert into payment_transactions (
         store_id, order_ref, idempotency_key, provider, provider_payment_id,
         subtotal_cents, tax_cents, total_cents, status
       ) values
         ($1,'SALE-B','p1-pay-b','CLOVER_REST_PAY','PAY-SHARED',1800,0,1800,'PENDING'),
         ($2,'SALE-C','p1-pay-c','CLOVER_REST_PAY','PAY-SHARED',1800,0,1800,'PENDING')`,
      [storeB.id, storeC.id],
    );

    process.env.CLOVER_WEBHOOK_SECRET = "clover_whsec_p1";
    const payload = JSON.stringify({
      id: "evt_clover_p1_shared",
      type: "PAYMENT",
      merchantId: "MERCH-B",
      objectId: "PAY-SHARED",
    });
    const signature = signCloverPayload("clover_whsec_p1", payload);
    await asAppRole(async () => {
      const routed = await cloverWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
        method: "POST",
        headers: { "content-type": "application/json", "x-clover-signature": signature },
        body: payload,
      }));
      expect(routed.status).toBe(200);
    });

    const paidB = await sqlOne<{ status: string }>(
      `select status from payment_transactions where store_id = $1 and provider_payment_id = 'PAY-SHARED'`,
      [storeB.id],
    );
    const paidC = await sqlOne<{ status: string }>(
      `select status from payment_transactions where store_id = $1 and provider_payment_id = 'PAY-SHARED'`,
      [storeC.id],
    );
    expect(paidB?.status).toBe("CAPTURED");
    expect(paidC?.status).toBe("PENDING");

    const missing = JSON.stringify({ id: "evt_clover_p1_missing", type: "PAYMENT", objectId: "PAY-SHARED" });
    const unknown = JSON.stringify({
      id: "evt_clover_p1_unknown",
      type: "PAYMENT",
      merchantId: "MERCH-UNKNOWN",
      objectId: "PAY-SHARED",
    });
    const missingRes = await cloverWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
      method: "POST",
      headers: { "content-type": "application/json", "x-clover-signature": signCloverPayload("clover_whsec_p1", missing) },
      body: missing,
    }));
    const unknownRes = await cloverWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
      method: "POST",
      headers: { "content-type": "application/json", "x-clover-signature": signCloverPayload("clover_whsec_p1", unknown) },
      body: unknown,
    }));
    expect(missingRes.status).toBe(400);
    expect(unknownRes.status).toBe(404);
    expect(missingRes.status).not.toBe(200);
    expect(unknownRes.status).not.toBe(200);

    const claimedMissing = await sqlOne<{ n: string }>(
      `select count(*)::text as n from clover_webhook_events where event_id in ('evt_clover_p1_missing','evt_clover_p1_unknown')`,
    );
    expect(Number(claimedMissing?.n ?? 0)).toBe(0);
    expect(flagship.id).toBeTruthy();
  });

  it("does not capture a Clover sale when live network calls fail", async () => {
    await ensureDevOwner();
    const { PUT: saveDevice } = await import("../src/app/api/v1/staff/payments/clover/route");
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const saved = await saveDevice(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover?store=the-printed-page-ingram", {
      method: "PUT",
      headers: originHeaders(),
      body: JSON.stringify({
        device_label: "Counter display",
        merchant_id: "MID-P1-LIVE",
        device_serial: "Clover-SN-P1",
        api_token: "clv_test_token_p1",
        environment: "SANDBOX",
      }),
    }));
    expect(saved.status).toBe(200);

    const originalFetch = globalThis.fetch;
    process.env.CLOVER_LIVE_NETWORK = "1";
    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as typeof fetch;
    try {
      const sale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({
          idempotency_key: "p1-clover-live-fail",
          subtotal_cents: 1800,
          tax_cents: 149,
          items: [{ title: "Counter sale", qty: 1, unit_price_cents: 1800 }],
          tenders: [{ provider: "CLOVER_REST_PAY", amount_cents: 1949 }],
        }),
      }));
      expect(sale.status).toBeGreaterThanOrEqual(400);
      const captured = await sqlOne<{ n: string }>(
        `select count(*)::text as n from payment_transactions
          where idempotency_key = 'p1-clover-live-fail' and status = 'CAPTURED'`,
      );
      expect(Number(captured?.n ?? 0)).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.CLOVER_LIVE_NETWORK;
    }
  });

  it("deletes a staff account, blocks later staff calls, and serializes a two-owner race", async () => {
    await ensureDevOwner();
    const store = await makeStore("p1-two-owner", "Two Owner Books", "user:owner-a");
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ('user:owner-b',$1,'OWNER','Owner B')
       on conflict (user_sub, store_id) do update set role = 'OWNER'`,
      [store.id],
    );
    await sql(
      `insert into store_staff_pins (store_id, user_sub, display_name, role, pin_hash)
       values
         ($1,'user:owner-a','Owner A','OWNER','scrypt$test-a'),
         ($1,'user:owner-b','Owner B','OWNER','scrypt$test-b')`,
      [store.id],
    );

    const tokenA = await signAccessToken("user:owner-a", "sid-owner-a");
    const tokenB = await signAccessToken("user:owner-b", "sid-owner-b");
    const { POST: deleteAccount } = await import("../src/app/api/v1/account/delete/route");
    const { POST: deleteAlias } = await import("../src/app/api/v1/account/deletion/route");
    const { GET: listPins } = await import("../src/app/api/v1/staff/pins/route");

    const sole = await makeStore("p1-sole-owner", "Sole Owner Books", "user:sole");
    const soleToken = await signAccessToken("user:sole", "sid-sole");
    const blocked = await deleteAlias(new Request("http://127.0.0.1:43123/api/v1/account/deletion", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${soleToken}`,
        "x-store-id": sole.id,
        "idempotency-key": randomUUID(),
      },
      body: JSON.stringify({ confirm: true }),
    }));
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      error: { message: "Assign another store owner before deleting your account." },
    });

    await asAppRole(async () => {
      const [first, second] = await Promise.all([
        deleteAccount(new Request("http://127.0.0.1:43123/api/v1/account/delete", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${tokenA}`,
            "x-store-id": store.id,
            "idempotency-key": randomUUID(),
          },
          body: JSON.stringify({ confirm: true }),
        })),
        deleteAlias(new Request("http://127.0.0.1:43123/api/v1/account/deletion", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${tokenB}`,
            "x-store-id": store.id,
            "idempotency-key": randomUUID(),
          },
          body: JSON.stringify({ confirm: true }),
        })),
      ]);
      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([200, 409]);
      const winner = first.status === 200 ? first : second;
      const loser = first.status === 409 ? first : second;
      expect(await winner.json()).toMatchObject({ data: { status: "COMPLETED" } });
      expect(await loser.json()).toMatchObject({
        error: { message: "Assign another store owner before deleting your account." },
      });
    });

    const remaining = await sql<{ user_sub: string; role: string }>(
      `select user_sub, role from store_memberships where store_id = $1 order by user_sub`,
      [store.id],
    );
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.role).toBe("OWNER");
    const deletedSub = remaining[0]?.user_sub === "user:owner-a" ? "user:owner-b" : "user:owner-a";
    const pins = await sql<{ user_sub: string }>(
      `select user_sub from store_staff_pins where store_id = $1 and user_sub = $2`,
      [store.id, deletedSub],
    );
    expect(pins).toHaveLength(0);
    const completed = await sqlOne<{ status: string; completed_at: string | null }>(
      `select status, completed_at::text from account_deletion_requests
        where user_sub = $1 and status = 'COMPLETED'
        order by created_at desc limit 1`,
      [deletedSub],
    );
    expect(completed?.status).toBe("COMPLETED");
    expect(completed?.completed_at).toBeTruthy();

    const deletedToken = deletedSub === "user:owner-a" ? tokenA : tokenB;
    const after = await listPins(new Request("http://127.0.0.1:43123/api/v1/staff/pins", {
      headers: { authorization: `Bearer ${deletedToken}`, "x-store-id": store.id },
    }));
    expect([401, 403]).toContain(after.status);
  });
});
