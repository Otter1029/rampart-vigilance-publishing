// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { decryptSecret, encryptSecret } from "./secrets";

export type CloverDevicePublic = {
  id: string;
  device_label: string;
  merchant_id: string;
  device_serial: string;
  environment: "SANDBOX" | "PRODUCTION";
  token_hint: string;
  status: "ACTIVE" | "DISCONNECTED";
  last_ping_at: string | null;
};

export type CloverDeviceSecret = CloverDevicePublic & {
  token: string | null;
};

function hintFor(token: string): string {
  const trimmed = token.trim();
  return trimmed.slice(-4) || "set";
}

export async function listCloverDevices(storeId: string): Promise<CloverDevicePublic[]> {
  return sql<CloverDevicePublic>(
    `select id, device_label, merchant_id, device_serial, environment, token_hint, status, last_ping_at::text
       from store_clover_devices
      where store_id = $1
      order by device_label`,
    [storeId],
  );
}

export async function activeCloverDevice(storeId: string): Promise<CloverDeviceSecret | null> {
  const row = await sqlOne<CloverDevicePublic & { token_ciphertext: string }>(
    `select id, device_label, merchant_id, device_serial, environment, token_hint, status,
            last_ping_at::text, token_ciphertext
       from store_clover_devices
      where store_id = $1 and status = 'ACTIVE'
      order by updated_at desc
      limit 1`,
    [storeId],
  );
  if (!row) return null;
  return { ...row, token: decryptSecret(row.token_ciphertext) };
}

async function claimCloverMerchant(storeId: string, merchantId: string): Promise<void> {
  const claimed = await sqlOne<{ result: string }>(
    `select app_private.claim_clover_merchant($1, $2) as result`,
    [storeId, merchantId],
  );
  if (claimed?.result === "taken") {
    throw Object.assign(new Error("That Clover merchant is already paired to another store."), { status: 409 });
  }
  if (claimed?.result !== "ok") {
    throw Object.assign(new Error("Enter the Clover merchant ID and device serial."), { status: 400 });
  }
}

export async function saveCloverDevice(input: {
  storeId: string;
  deviceLabel: string;
  merchantId: string;
  deviceSerial: string;
  environment: "SANDBOX" | "PRODUCTION";
  apiToken?: string;
}): Promise<CloverDevicePublic> {
  if (!input.merchantId || !input.deviceSerial) {
    throw Object.assign(new Error("Enter the Clover merchant ID and device serial."), { status: 400 });
  }
  const existing = await sqlOne<{ id: string; token_ciphertext: string; token_hint: string }>(
    `select id, token_ciphertext, token_hint from store_clover_devices where store_id = $1 and device_serial = $2`,
    [input.storeId, input.deviceSerial],
  );
  const token = input.apiToken?.trim() || "";
  if (!existing && !token) {
    throw Object.assign(new Error("Paste the Clover API token to pair this device."), { status: 400 });
  }
  await claimCloverMerchant(input.storeId, input.merchantId);
  const ciphertext = token ? encryptSecret(token) : existing!.token_ciphertext;
  const hint = token ? hintFor(token) : existing!.token_hint;
  const row = await sqlOne<CloverDevicePublic>(
    `insert into store_clover_devices (
       store_id, device_label, merchant_id, device_serial, environment, token_ciphertext, token_hint, status, updated_at
     ) values ($1,$2,$3,$4,$5,$6,$7,'ACTIVE', now())
     on conflict (store_id, device_serial) do update set
       device_label = excluded.device_label,
       merchant_id = excluded.merchant_id,
       environment = excluded.environment,
       token_ciphertext = excluded.token_ciphertext,
       token_hint = excluded.token_hint,
       status = 'ACTIVE',
       updated_at = now()
     returning id, device_label, merchant_id, device_serial, environment, token_hint, status, last_ping_at::text`,
    [input.storeId, input.deviceLabel, input.merchantId, input.deviceSerial, input.environment, ciphertext, hint],
  );
  if (!row) throw new Error("Could not save the Clover device.");
  await sql(`select app_private.release_unused_clover_merchants($1)`, [input.storeId]);
  return row;
}

export async function disconnectCloverDevice(storeId: string, deviceId: string): Promise<void> {
  await sql(
    `update store_clover_devices set status = 'DISCONNECTED', updated_at = now() where store_id = $1 and id = $2`,
    [storeId, deviceId],
  );
}

export async function markCloverPing(storeId: string, deviceId: string): Promise<void> {
  await sql(
    `update store_clover_devices set last_ping_at = now(), updated_at = now() where store_id = $1 and id = $2`,
    [storeId, deviceId],
  );
}

export function cloverResponseLeaksSecret(payload: unknown): boolean {
  const text = JSON.stringify(payload);
  return /token_ciphertext|api_token|Bearer /i.test(text);
}
