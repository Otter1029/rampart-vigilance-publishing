// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { loadSquareConfig } from "../src/lib/square";
import { clearTenantContext } from "../src/lib/tenant-context";

const previous = {
  token: process.env.SQUARE_ACCESS_TOKEN,
  location: process.env.SQUARE_LOCATION_ID,
  webhook: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY,
  google: process.env.GOOGLE_BOOKS_API_KEY,
  notify: process.env.SQUARE_WEBHOOK_NOTIFICATION_URL,
};

afterEach(() => {
  restoreEnv("SQUARE_ACCESS_TOKEN", previous.token);
  restoreEnv("SQUARE_LOCATION_ID", previous.location);
  restoreEnv("SQUARE_WEBHOOK_SIGNATURE_KEY", previous.webhook);
  restoreEnv("GOOGLE_BOOKS_API_KEY", previous.google);
  restoreEnv("SQUARE_WEBHOOK_NOTIFICATION_URL", previous.notify);
  clearTenantContext();
});

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function secondStore() {
  const id = randomUUID();
  await sql(
    `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name, square_location_id)
     values ($1,$2,'Second Shop','Second Shop','100 Main Street',825,'America/Chicago', false, 'Second Shop', $3)`,
    [id, `second-shop-${id.slice(0, 8)}`, `LOC-${id.slice(0, 8)}`],
  );
  await sql(`insert into store_settings (store_id) values ($1)`, [id]);
  return id;
}

describe("square tenant credential isolation", () => {
  it("uses host Square env only for the flagship store and never for another tenant", async () => {
    await ensureStoreReady();
    process.env.SQUARE_ACCESS_TOKEN = "flagship-env-token";
    process.env.SQUARE_LOCATION_ID = "FLAGSHIP-ENV-LOC";
    process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = "flagship-env-webhook";
    process.env.GOOGLE_BOOKS_API_KEY = "flagship-env-google";
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    const otherId = await secondStore();
    await sql(
      `update store_settings set square_access_token = null, square_webhook_signature_key = null, google_books_api_key = null where store_id in ($1, $2)`,
      [flagship!.id, otherId],
    );
    const previousLocation = await sqlOne<{ square_location_id: string | null }>(
      `select square_location_id from stores where id = $1`,
      [flagship!.id],
    );
    await sql(`update stores set square_location_id = null where id = $1`, [flagship!.id]);

    const flagshipConfig = await loadSquareConfig(flagship!.id);
    const otherConfig = await loadSquareConfig(otherId);
    expect(flagshipConfig.accessToken).toBe("flagship-env-token");
    expect(flagshipConfig.locationId).toBe("FLAGSHIP-ENV-LOC");
    expect(flagshipConfig.webhookKey).toBe("flagship-env-webhook");
    expect(flagshipConfig.googleBooksKey).toBe("flagship-env-google");
    expect(otherConfig.accessToken).toBeNull();
    expect(otherConfig.webhookKey).toBeNull();
    expect(otherConfig.googleBooksKey).toBeNull();
    expect(otherConfig.locationId).not.toBe("FLAGSHIP-ENV-LOC");
    await sql(`update stores set square_location_id = $2 where id = $1`, [flagship!.id, previousLocation?.square_location_id ?? null]);
  });

  it("keeps a store on its own Square token even when host env credentials are set", async () => {
    await ensureStoreReady();
    process.env.SQUARE_ACCESS_TOKEN = "flagship-env-token";
    const otherId = await secondStore();
    await sql(`update store_settings set square_access_token = $2 where store_id = $1`, [otherId, "second-store-token"]);
    const otherConfig = await loadSquareConfig(otherId);
    expect(otherConfig.accessToken).toBe("second-store-token");
  });

  it("rejects a Square webhook signed with another store key for a mapped location", async () => {
    await ensureStoreReady();
    delete process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    const otherId = await secondStore();
    const other = await sqlOne<{ square_location_id: string }>(`select square_location_id from stores where id = $1`, [otherId]);
    await sql(`update store_settings set square_webhook_signature_key = $2 where store_id = $1`, [flagship!.id, "flagship-webhook-key"]);
    await sql(`update store_settings set square_webhook_signature_key = $2 where store_id = $1`, [otherId, "second-webhook-key"]);

    const url = "http://127.0.0.1:43123/api/webhooks/square";
    process.env.SQUARE_WEBHOOK_NOTIFICATION_URL = url;
    const body = JSON.stringify({
      event_id: `evt-${randomUUID()}`,
      type: "inventory.count.updated",
      data: { object: { inventory_counts: [{ location_id: other!.square_location_id, quantity: "1" }] } },
    });
    const wrong = createHmac("sha256", "flagship-webhook-key").update(url + body).digest("base64");
    const right = createHmac("sha256", "second-webhook-key").update(url + body).digest("base64");
    const { POST } = await import("../src/app/api/webhooks/square/route");
    const rejected = await POST(new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-square-hmacsha256-signature": wrong },
      body,
    }));
    expect(rejected.status).toBe(403);
    const accepted = await POST(new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-square-hmacsha256-signature": right },
      body,
    }));
    expect(accepted.status).toBe(200);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
