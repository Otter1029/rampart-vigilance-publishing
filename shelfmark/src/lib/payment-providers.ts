// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import type { PaymentProviderName } from "./payments/adapter";

export type StorePaymentProvider = {
  id: string;
  store_id: string;
  provider: PaymentProviderName;
  is_default: boolean;
  is_enabled: boolean;
  mode: "SANDBOX" | "LIVE";
  connected_account_id: string | null;
  terminal_location_id: string | null;
  platform_fee_bps: number;
  platform_fee_fixed_cts: number;
};

const PROVIDERS: PaymentProviderName[] = ["SQUARE", "STRIPE_CONNECT", "EXTERNAL_TERMINAL", "CLOVER_REST_PAY"];

const PROVIDER_SELECT = `id, store_id, provider, is_default, is_enabled, mode, connected_account_id, terminal_location_id,
            platform_fee_bps, platform_fee_fixed_cts`;

export function memoryPaymentProvider(storeId: string, provider: PaymentProviderName): StorePaymentProvider {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    store_id: storeId,
    provider,
    is_default: provider === "SQUARE",
    is_enabled: true,
    mode: "SANDBOX",
    connected_account_id: null,
    terminal_location_id: null,
    platform_fee_bps: 0,
    platform_fee_fixed_cts: 0,
  };
}

export async function ensurePaymentProviders(storeId: string): Promise<StorePaymentProvider[]> {
  for (const provider of PROVIDERS) {
    await sql(
      `insert into store_payment_providers (store_id, provider, is_default, is_enabled, mode)
       values ($1,$2,$3,true,'SANDBOX')
       on conflict (store_id, provider) do nothing`,
      [storeId, provider, provider === "SQUARE"],
    );
  }
  await sql(
    `insert into accounting_account_maps (store_id) values ($1) on conflict (store_id) do nothing`,
    [storeId],
  );
  return listPaymentProviders(storeId);
}

export async function listPaymentProviders(storeId: string): Promise<StorePaymentProvider[]> {
  return sql<StorePaymentProvider>(
    `select ${PROVIDER_SELECT}
       from store_payment_providers
      where store_id = $1
      order by provider`,
    [storeId],
  );
}

export async function paymentProviderFor(
  storeId: string,
  provider: PaymentProviderName,
): Promise<StorePaymentProvider> {
  const row = await sqlOne<StorePaymentProvider>(
    `select ${PROVIDER_SELECT}
       from store_payment_providers
      where store_id = $1 and provider = $2
      limit 1`,
    [storeId, provider],
  );
  return row ?? memoryPaymentProvider(storeId, provider);
}

export async function defaultPaymentProvider(storeId: string): Promise<StorePaymentProvider | null> {
  const row = await sqlOne<StorePaymentProvider>(
    `select ${PROVIDER_SELECT}
       from store_payment_providers
      where store_id = $1 and is_default = true
      limit 1`,
    [storeId],
  );
  if (row) return row;
  const listed = await listPaymentProviders(storeId);
  return listed[0] ?? memoryPaymentProvider(storeId, "SQUARE");
}

export async function savePaymentProvider(input: {
  storeId: string;
  provider: PaymentProviderName;
  isDefault?: boolean;
  isEnabled?: boolean;
  connectedAccountId?: string | null;
  terminalLocationId?: string | null;
  platformFeeBps?: number;
  platformFeeFixedCts?: number;
  actor: string;
}): Promise<StorePaymentProvider[]> {
  await ensurePaymentProviders(input.storeId);
  if (input.isDefault) {
    await sql(`update store_payment_providers set is_default = false, updated_at = now() where store_id = $1`, [input.storeId]);
  }
  await sql(
    `update store_payment_providers
        set is_default = coalesce($3, is_default),
            is_enabled = coalesce($4, is_enabled),
            mode = 'SANDBOX',
            connected_account_id = coalesce($5, connected_account_id),
            terminal_location_id = coalesce($6, terminal_location_id),
            platform_fee_bps = coalesce($7, platform_fee_bps),
            platform_fee_fixed_cts = coalesce($8, platform_fee_fixed_cts),
            updated_by = $9,
            updated_at = now()
      where store_id = $1 and provider = $2`,
    [
      input.storeId,
      input.provider,
      input.isDefault ?? null,
      input.isEnabled ?? null,
      input.connectedAccountId ?? null,
      input.terminalLocationId ?? null,
      input.platformFeeBps ?? null,
      input.platformFeeFixedCts ?? null,
      input.actor,
    ],
  );
  return listPaymentProviders(input.storeId);
}
