// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, sqlPrivileged } from "./db";
import { type ChannelKind } from "./channel-kinds";

export { CHANNEL_KINDS, CHANNEL_LABELS, isChannelKind, type ChannelKind } from "./channel-kinds";

export type StoreChannel = {
  id: string;
  kind: ChannelKind;
  label: string;
  url: string;
  is_public: boolean;
  is_enabled: boolean;
  sort_order: number;
};

const BLOCKED_SCHEMES = /^(javascript|data|vbscript|file|http):/i;

export function safeHttpsUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw || BLOCKED_SCHEMES.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || parsed.hostname === "localhost") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function listChannels(storeId: string, publicOnly = false): Promise<StoreChannel[]> {
  return sql<StoreChannel>(
    `select id, kind, label, url, is_public, is_enabled, sort_order
       from store_channels
      where store_id = $1
        and ($2::boolean = false or (is_public = true and is_enabled = true))
      order by sort_order, label`,
    [storeId, publicOnly],
  );
}

export async function listPublicChannelsBySlug(storeSlug: string): Promise<StoreChannel[]> {
  return sql<StoreChannel>(
    `select id, kind, label, url, is_public, is_enabled, sort_order
       from app_private.public_store_channels($1)`,
    [storeSlug],
  );
}

export async function seedFlagshipChannels(storeId: string): Promise<void> {
  await sqlPrivileged(
    `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
     select $1, 'WEBSITE', 'Website', 'https://www.theprintedpage-ingram.com/', true, true, 1
      where not exists (select 1 from store_channels where store_id = $1 and kind = 'WEBSITE')`,
    [storeId],
  );
  await sqlPrivileged(
    `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
     select $1, 'FACEBOOK', 'Facebook', 'https://www.facebook.com/profile.php?id=61575443351931', true, true, 2
      where not exists (select 1 from store_channels where store_id = $1 and kind = 'FACEBOOK')`,
    [storeId],
  );
}

export async function upsertChannel(input: {
  storeId: string;
  kind: ChannelKind;
  label: string;
  url: string;
  isPublic: boolean;
  isEnabled: boolean;
  sortOrder: number;
}): Promise<StoreChannel> {
  const url = safeHttpsUrl(input.url);
  if (!url) throw new Error("Use an https:// link. javascript:, data:, and http:// are rejected.");
  if (input.kind === "CUSTOM") {
    const row = await sqlOne<StoreChannel>(
      `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7)
       returning id, kind, label, url, is_public, is_enabled, sort_order`,
      [input.storeId, input.kind, input.label, url, input.isPublic, input.isEnabled, input.sortOrder],
    );
    if (!row) throw new Error("Could not save that link.");
    return row;
  }
  const existing = await sqlOne<{ id: string }>(
    `select id from store_channels where store_id = $1 and kind = $2`,
    [input.storeId, input.kind],
  );
  if (existing) {
    const row = await sqlOne<StoreChannel>(
      `update store_channels
          set label = $3, url = $4, is_public = $5, is_enabled = $6, sort_order = $7, updated_at = now()
        where store_id = $1 and id = $2
        returning id, kind, label, url, is_public, is_enabled, sort_order`,
      [input.storeId, existing.id, input.label, url, input.isPublic, input.isEnabled, input.sortOrder],
    );
    if (!row) throw new Error("Could not save that link.");
    return row;
  }
  const row = await sqlOne<StoreChannel>(
    `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
     values ($1,$2,$3,$4,$5,$6,$7)
     returning id, kind, label, url, is_public, is_enabled, sort_order`,
    [input.storeId, input.kind, input.label, url, input.isPublic, input.isEnabled, input.sortOrder],
  );
  if (!row) throw new Error("Could not save that link.");
  return row;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
