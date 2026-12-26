// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql, sqlOne } from "./db";
import { decryptSecret } from "./secrets";

export type SquareConfig = {
  accessToken: string | null;
  locationId: string | null;
  locationName: string;
  webhookKey: string | null;
  environment: string;
  googleBooksKey: string | null;
};

export async function loadSquareConfig(storeId: string): Promise<SquareConfig> {
  const row = await sqlOne<{
    square_access_token: string | null;
    square_webhook_signature_key: string | null;
    google_books_api_key: string | null;
    square_environment: string;
    square_location_id: string | null;
    square_location_name: string;
    display_name: string;
    is_flagship: boolean;
  }>(
    `select st.square_access_token, st.square_webhook_signature_key, st.google_books_api_key, st.square_environment,
            s.square_location_id, s.square_location_name, s.display_name, s.is_flagship
     from stores s
     join store_settings st on st.store_id = s.id
     where s.id = $1`,
    [storeId],
  );
  const flagshipEnv = Boolean(row?.is_flagship);
  return {
    accessToken: decryptSecret(row?.square_access_token) || (flagshipEnv ? process.env.SQUARE_ACCESS_TOKEN?.trim() || null : null),
    locationId: row?.square_location_id || (flagshipEnv ? process.env.SQUARE_LOCATION_ID?.trim() || null : null),
    locationName: row?.square_location_name || row?.display_name || "Bookstore",
    webhookKey: decryptSecret(row?.square_webhook_signature_key) || (flagshipEnv ? process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim() || null : null),
    environment: row?.square_environment || "production",
    googleBooksKey: decryptSecret(row?.google_books_api_key) || (flagshipEnv ? process.env.GOOGLE_BOOKS_API_KEY?.trim() || null : null),
  };
}

export function maskSecret(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}

export function verifySquareSignature(signatureKey: string, notificationUrl: string, body: string, header: string | null): boolean {
  if (!header) return false;
  const digest = createHmac("sha256", signatureKey).update(notificationUrl + body).digest("base64");
  const left = Buffer.from(digest);
  const right = Buffer.from(header);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function pushCatalogToSquare(storeId: string): Promise<{ pushed: number; skipped: string }> {
  const config = await loadSquareConfig(storeId);
  if (!config.accessToken || !config.locationId) {
    await sql(
      `insert into sync_log (store_id, kind, status, detail) values ($1, 'square_catalog_push', 'skipped', $2)`,
      [storeId, "Square access token or location ID is not configured. CSV export remains available."],
    );
    return { pushed: 0, skipped: "Square is not connected. Export the CSV or add a token and location ID in Settings." };
  }
  const host = config.environment === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
  const items = await sql<{
    id: string;
    title: string;
    sku: string;
    isbn_13: string | null;
    upc: string | null;
    retail_price_cents: number | null;
    square_item_id: string | null;
    square_variation_id: string | null;
    square_catalog_version: string | null;
    item_type: string;
    track_inventory_in_square: boolean;
  }>(
    `select id, title, sku, isbn_13, upc, retail_price_cents, square_item_id, square_variation_id, square_catalog_version::text,
            item_type, track_inventory_in_square
     from catalog_items
     where store_id = $1 and archived_at is null and qty_on_hand > 0 and is_sample = false
     order by title
     limit 100`,
    [storeId],
  );

  let pushed = 0;
  for (const item of items) {
    const idempotency = `${storeId}:${item.id}:${item.sku}`.slice(0, 45);
    const body = {
      idempotency_key: idempotency,
      object: {
        type: "ITEM",
        id: item.square_item_id || `#${item.sku}`.slice(0, 40),
        version: item.square_catalog_version ? Number(item.square_catalog_version) : undefined,
        item_data: {
          name: item.title,
          variations: [
            {
              type: "ITEM_VARIATION",
              id: item.square_variation_id || `#${item.sku}-v`.slice(0, 40),
              item_variation_data: {
                name: "Regular",
                sku: item.sku,
                upc: item.isbn_13 || item.upc || undefined,
                pricing_type: item.retail_price_cents === null ? "VARIABLE_PRICING" : "FIXED_PRICING",
                price_money:
                  item.retail_price_cents === null
                    ? undefined
                    : { amount: item.retail_price_cents, currency: "USD" },
                track_inventory: item.item_type === "coffee_beverage" ? false : item.track_inventory_in_square,
              },
            },
          ],
        },
      },
    };
    const response = await fetch(`${host}/v2/catalog/object`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        "content-type": "application/json",
        "square-version": "2025-10-16",
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as {
      catalog_object?: { id?: string; version?: number; item_data?: { variations?: Array<{ id?: string }> } };
      errors?: Array<{ detail?: string }>;
    } | null;
    if (!response.ok) {
      const detail = payload?.errors?.[0]?.detail || `Square returned ${response.status}`;
      await sql(`insert into sync_log (store_id, kind, status, detail) values ($1,'square_catalog_push','error',$2)`, [storeId, detail]);
      throw new Error(detail);
    }
    const variationId = payload?.catalog_object?.item_data?.variations?.[0]?.id ?? null;
    await sql(
      `update catalog_items
       set square_item_id = $3, square_variation_id = $4, square_catalog_version = $5, square_synced_at = now(), updated_at = now()
       where store_id = $1 and id = $2`,
      [storeId, item.id, payload?.catalog_object?.id ?? null, variationId, payload?.catalog_object?.version ?? null],
    );
    pushed += 1;
  }
  await sql(`insert into sync_log (store_id, kind, status, detail) values ($1,'square_catalog_push','ok',$2)`, [
    storeId,
    `Pushed ${pushed} items to Square.`,
  ]);
  return { pushed, skipped: "" };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
