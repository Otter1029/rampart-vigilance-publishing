// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { POST } from "../src/app/api/webhooks/square/route";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { verifyCloverSignature, signCloverTimestampedPayload } from "../src/lib/payments/clover-adapter";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";

const url = "https://cypressbound.example/api/webhooks/square";
const key = "square-sale-webhook-key";
const locationId = "L0RATPV4R8C7M";

const previous = {
  webhook: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY,
  notify: process.env.SQUARE_WEBHOOK_NOTIFICATION_URL,
  token: process.env.SQUARE_ACCESS_TOKEN,
};

afterEach(() => {
  restoreEnv("SQUARE_WEBHOOK_SIGNATURE_KEY", previous.webhook);
  restoreEnv("SQUARE_WEBHOOK_NOTIFICATION_URL", previous.notify);
  restoreEnv("SQUARE_ACCESS_TOKEN", previous.token);
  clearTenantContext();
});

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function sign(body: string, secret = key): string {
  return createHmac("sha256", secret).update(url + body).digest("base64");
}

async function postSquare(body: string, signature = sign(body)) {
  process.env.SQUARE_WEBHOOK_NOTIFICATION_URL = url;
  process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = key;
  return POST(new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-square-hmacsha256-signature": signature },
    body,
  }));
}

async function flagshipStore() {
  await ensureStoreReady();
  await sql(`update stores set square_location_id = $1 where slug = 'the-printed-page-ingram'`, [locationId]);
  const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  if (!store) throw new Error("Flagship store missing");
  return store.id;
}

async function linkedItem(storeId: string, variationId: string, qty: number) {
  const sku = `SQTEST-${variationId}`;
  await sql(
    `insert into catalog_items (store_id, item_type, sku, title, retail_price_cents, qty_on_hand, square_variation_id, metadata_source)
     values ($1,'book_new',$2,'Dollar test book',100,$3,$4,'manual')
     on conflict (store_id, sku) do update set qty_on_hand = excluded.qty_on_hand, square_variation_id = excluded.square_variation_id`,
    [storeId, sku, qty, variationId],
  );
  const item = await sqlOne<{ id: string; qty_on_hand: number }>(
    `select id, qty_on_hand from catalog_items where store_id = $1 and sku = $2`,
    [storeId, sku],
  );
  if (!item) throw new Error("Test item missing");
  return item;
}

describe("Square sale recording", () => {
  it("returns 403 for a bad signature even when the body is not JSON", async () => {
    await flagshipStore();
    const response = await postSquare("{not-json", sign("{not-json", "wrong-key"));
    expect(response.status).toBe(403);
  });

  it("returns 503 when the notification URL is unset", async () => {
    await flagshipStore();
    delete process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;
    process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = key;
    const body = JSON.stringify({ event_id: `evt-${randomUUID()}`, type: "payment.updated" });
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-square-hmacsha256-signature": sign(body) },
      body,
    }));
    expect(response.status).toBe(503);
  });

  it("records a Square sale once across three retries and lowers stock", async () => {
    const storeId = await flagshipStore();
    const variationId = `VAR-${randomUUID().slice(0, 8)}`;
    const item = await linkedItem(storeId, variationId, 3);
    const paymentId = `pay-${randomUUID()}`;
    const body = JSON.stringify({
      event_id: `evt-${paymentId}`,
      type: "payment.updated",
      data: {
        object: {
          payment: {
            id: paymentId,
            status: "COMPLETED",
            location_id: locationId,
            order_id: `ord-${paymentId}`,
            amount_money: { amount: 100, currency: "USD" },
          },
          order: {
            id: `ord-${paymentId}`,
            location_id: locationId,
            line_items: [{
              catalog_object_id: variationId,
              name: "Dollar test book",
              quantity: "1",
              base_price_money: { amount: 100, currency: "USD" },
              total_money: { amount: 100, currency: "USD" },
            }],
          },
        },
      },
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await postSquare(body);
      expect(response.status).toBe(200);
    }
    const payments = await sql<{ id: string }>(
      `select id from payment_transactions where store_id = $1 and provider_payment_id = $2`,
      [storeId, paymentId],
    );
    expect(payments).toHaveLength(1);
    const lines = await sql<{ qty: number; catalog_item_id: string | null }>(
      `select qty, catalog_item_id from sale_lines where store_id = $1 and order_ref = $2`,
      [storeId, `SQ-${paymentId}`],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.catalog_item_id).toBe(item.id);
    const after = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item.id]);
    expect(after?.qty_on_hand).toBe(2);
    const receipts = await sql(`select order_ref from sale_receipts where store_id = $1 and order_ref = $2`, [storeId, `SQ-${paymentId}`]);
    expect(receipts).toHaveLength(1);
  });

  it("routes a refund by refund location and records the money without restocking a money-only refund", async () => {
    const storeId = await flagshipStore();
    const variationId = `VAR-${randomUUID().slice(0, 8)}`;
    const item = await linkedItem(storeId, variationId, 2);
    const paymentId = `pay-${randomUUID()}`;
    const saleBody = JSON.stringify({
      event_id: `evt-sale-${paymentId}`,
      type: "payment.updated",
      data: {
        object: {
          payment: {
            id: paymentId,
            status: "COMPLETED",
            location_id: locationId,
            amount_money: { amount: 100, currency: "USD" },
          },
          order: {
            location_id: locationId,
            line_items: [{
              catalog_object_id: variationId,
              name: "Dollar test book",
              quantity: "1",
              base_price_money: { amount: 100, currency: "USD" },
              total_money: { amount: 100, currency: "USD" },
            }],
          },
        },
      },
    });
    expect((await postSquare(saleBody)).status).toBe(200);
    const refundId = `ref-${randomUUID()}`;
    const refundBody = JSON.stringify({
      event_id: `evt-${refundId}`,
      type: "refund.updated",
      data: {
        object: {
          refund: {
            id: refundId,
            status: "COMPLETED",
            location_id: locationId,
            payment_id: paymentId,
            amount_money: { amount: 100, currency: "USD" },
          },
        },
      },
    });
    const refunded = await postSquare(refundBody);
    expect(refunded.status).toBe(200);
    const refundPayload = await refunded.json() as { quarantined?: boolean };
    expect(refundPayload.quarantined).toBeUndefined();
    const payment = await sqlOne<{ status: string; refunded_cents: number }>(
      `select status, refunded_cents from payment_transactions where store_id = $1 and provider_payment_id = $2`,
      [storeId, paymentId],
    );
    expect(payment?.status).toBe("REFUNDED");
    expect(payment?.refunded_cents).toBe(100);
    const refundRow = await sqlOne<{ square_refund_id: string; restocked: boolean }>(
      `select square_refund_id, restocked from square_refunds where store_id = $1 and square_refund_id = $2`,
      [storeId, refundId],
    );
    expect(refundRow?.restocked).toBe(false);
    const after = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [item.id]);
    expect(after?.qty_on_hand).toBe(1);
  });

  it("does not treat order.updated as a payment", async () => {
    const storeId = await flagshipStore();
    const orderId = `ord-${randomUUID()}`;
    const body = JSON.stringify({
      event_id: `evt-${orderId}`,
      type: "order.updated",
      data: {
        object: {
          order_updated: { order_id: orderId, location_id: locationId, state: "COMPLETED" },
          order: {
            id: orderId,
            location_id: locationId,
            state: "COMPLETED",
            line_items: [{ name: "Dollar test book", quantity: "1", total_money: { amount: 100, currency: "USD" } }],
          },
        },
      },
    });
    const response = await postSquare(body);
    expect(response.status).toBe(200);
    const payments = await sql(
      `select id from payment_transactions where store_id = $1 and order_ref = $2`,
      [storeId, `SQ-${orderId}`],
    );
    expect(payments).toHaveLength(0);
    const event = await sqlOne<{ processed_at: string | null }>(
      `select processed_at::text from square_webhook_events where square_event_id = $1`,
      [`evt-${orderId}`],
    );
    expect(event?.processed_at).toBeTruthy();
  });

  it("queues every inventory count in one event and leaves qty_on_hand unchanged", async () => {
    const storeId = await flagshipStore();
    const firstVar = `VAR-${randomUUID().slice(0, 8)}`;
    const secondVar = `VAR-${randomUUID().slice(0, 8)}`;
    const first = await linkedItem(storeId, firstVar, 4);
    const second = await linkedItem(storeId, secondVar, 5);
    const eventId = `evt-count-${randomUUID()}`;
    const body = JSON.stringify({
      event_id: eventId,
      type: "inventory.count.updated",
      data: {
        object: {
          inventory_counts: [
            { catalog_object_id: firstVar, location_id: locationId, state: "IN_STOCK", quantity: "1" },
            { catalog_object_id: secondVar, location_id: locationId, state: "IN_STOCK", quantity: "2" },
          ],
        },
      },
    });
    expect((await postSquare(body)).status).toBe(200);
    const queued = await sql<{ square_variation_id: string }>(
      `select square_variation_id from square_reconciliation_queue
        where store_id = $1 and webhook_event_id = $2 and reason = 'COUNT_DRIFT'
        order by square_variation_id`,
      [storeId, eventId],
    );
    expect(queued.map((row) => row.square_variation_id).sort()).toEqual([firstVar, secondVar].sort());
    const firstAfter = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [first.id]);
    const secondAfter = await sqlOne<{ qty_on_hand: number }>(`select qty_on_hand from catalog_items where id = $1`, [second.id]);
    expect(firstAfter?.qty_on_hand).toBe(4);
    expect(secondAfter?.qty_on_hand).toBe(5);
  });

  it("reprocesses a webhook row whose processed_at is still empty", async () => {
    const storeId = await flagshipStore();
    const variationId = `VAR-${randomUUID().slice(0, 8)}`;
    await linkedItem(storeId, variationId, 2);
    const paymentId = `pay-${randomUUID()}`;
    const eventId = `evt-retry-${paymentId}`;
    const body = JSON.stringify({
      event_id: eventId,
      type: "payment.updated",
      data: {
        object: {
          payment: {
            id: paymentId,
            status: "COMPLETED",
            location_id: locationId,
            amount_money: { amount: 100, currency: "USD" },
          },
          order: {
            location_id: locationId,
            line_items: [{
              catalog_object_id: variationId,
              name: "Dollar test book",
              quantity: "1",
              base_price_money: { amount: 100, currency: "USD" },
              total_money: { amount: 100, currency: "USD" },
            }],
          },
        },
      },
    });
    await sql(
      `insert into square_webhook_events (
         store_id, square_event_id, event_type, square_location_id, signature_valid, payload, process_error
       ) values ($1,$2,'payment.updated',$3,true,$4::jsonb,'earlier failure')`,
      [storeId, eventId, locationId, body],
    );
    const response = await postSquare(body);
    expect(response.status).toBe(200);
    const payment = await sqlOne<{ id: string }>(
      `select id from payment_transactions where store_id = $1 and provider_payment_id = $2`,
      [storeId, paymentId],
    );
    expect(payment?.id).toBeTruthy();
    const event = await sqlOne<{ processed_at: string | null; process_error: string | null }>(
      `select processed_at::text, process_error from square_webhook_events where square_event_id = $1`,
      [eventId],
    );
    expect(event?.processed_at).toBeTruthy();
    expect(event?.process_error).toBeNull();
  });

  it("keeps a recorded Square sale inside the store when read as cypressbound_app", async () => {
    const storeId = await flagshipStore();
    const variationId = `VAR-${randomUUID().slice(0, 8)}`;
    await linkedItem(storeId, variationId, 2);
    const paymentId = `pay-${randomUUID()}`;
    const body = JSON.stringify({
      event_id: `evt-rls-${paymentId}`,
      type: "payment.updated",
      data: {
        object: {
          payment: {
            id: paymentId,
            status: "COMPLETED",
            location_id: locationId,
            amount_money: { amount: 100, currency: "USD" },
          },
          order: {
            location_id: locationId,
            line_items: [{
              catalog_object_id: variationId,
              name: "Dollar test book",
              quantity: "1",
              base_price_money: { amount: 100, currency: "USD" },
              total_money: { amount: 100, currency: "USD" },
            }],
          },
        },
      },
    });
    expect((await postSquare(body)).status).toBe(200);

    const otherId = randomUUID();
    await sql(
      `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name, square_location_id)
       values ($1,$2,'Other Shop','Other Shop','100 Main Street',825,'America/Chicago', false, 'Other Shop', $3)`,
      [otherId, `other-shop-${otherId.slice(0, 8)}`, `LOC-${otherId.slice(0, 8)}`],
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ('owner-flagship',$1,'OWNER','Owner'), ('owner-other',$2,'OWNER','Other')`,
      [storeId, otherId],
    );

    const visible = await runWithTenant({ userSub: "owner-flagship", storeId, role: "OWNER" }, async () => {
      const role = await sqlOne<{ role: string }>(`select current_user as role`);
      const rows = await sql(`select id from payment_transactions where provider_payment_id = $1`, [paymentId]);
      return { role: role?.role, count: rows.length };
    });
    expect(visible.role).toBe("cypressbound_app");
    expect(visible.count).toBe(1);

    const hidden = await runWithTenant({ userSub: "owner-other", storeId: otherId, role: "OWNER" }, async () => {
      const role = await sqlOne<{ role: string }>(`select current_user as role`);
      const rows = await sql(`select id from payment_transactions where provider_payment_id = $1`, [paymentId]);
      return { role: role?.role, count: rows.length };
    });
    expect(hidden.role).toBe("cypressbound_app");
    expect(hidden.count).toBe(0);

    await expect(runWithTenant({ userSub: "square-webhook", storeId: otherId, role: "SQUARE_WEBHOOK" }, async () => {
      await sql(
        `insert into sale_lines (store_id, order_ref, title, qty, unit_price_cents, line_total_cents)
         values ($1,'SQ-CROSS','Cross store',1,100,100)`,
        [storeId],
      );
    })).rejects.toThrow();
  });

  it("rejects a Clover signature whose timestamp is more than five minutes old", () => {
    const body = "{\"id\":\"evt_1\"}";
    const fresh = Math.floor(Date.now() / 1000);
    const stale = fresh - 301;
    const freshHeader = `t=${fresh},v1=${signCloverTimestampedPayload("clover-secret", fresh, body)}`;
    const staleHeader = `t=${stale},v1=${signCloverTimestampedPayload("clover-secret", stale, body)}`;
    expect(verifyCloverSignature("clover-secret", body, freshHeader)).toBe(true);
    expect(verifyCloverSignature("clover-secret", body, staleHeader)).toBe(false);
  });
});
