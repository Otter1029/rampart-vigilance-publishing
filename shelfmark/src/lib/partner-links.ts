// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { runWithTenant } from "./tenant-context";

export type WholesaleSettings = {
  store_id: string;
  ingram_account_number: string | null;
  store_san: string | null;
  bookshop_org_url: string | null;
  libro_fm_url: string | null;
  updated_at: string;
};

function bad(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}

export function normalizePartnerUrl(value: unknown, host: "bookshop.org" | "libro.fm"): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") bad("Enter a full https link, or leave the field empty.");
  const raw = value.trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    bad("Enter a full https link, or leave the field empty.");
  }
  if (parsed.protocol !== "https:") bad("Partner links must start with https.");
  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== host && hostname !== `www.${host}`) {
    bad(host === "bookshop.org" ? "Use a Bookshop.org shop link." : "Use a Libro.fm audiobook link.");
  }
  if (parsed.username || parsed.password) bad("Partner links cannot include a sign-in name.");
  return parsed.toString();
}

export async function loadWholesaleSettings(storeId: string): Promise<WholesaleSettings> {
  const row = await sqlOne<WholesaleSettings>(
    `select store_id, ingram_account_number, store_san, bookshop_org_url, libro_fm_url, updated_at
       from store_wholesale_settings where store_id = $1`,
    [storeId],
  );
  return row ?? {
    store_id: storeId,
    ingram_account_number: null,
    store_san: null,
    bookshop_org_url: null,
    libro_fm_url: null,
    updated_at: new Date().toISOString(),
  };
}

export async function saveWholesaleSettings(storeId: string, input: {
  ingramAccountNumber?: unknown;
  storeAccountCode?: unknown;
  bookshopOrgUrl?: unknown;
  libroFmUrl?: unknown;
}): Promise<WholesaleSettings> {
  const account = typeof input.ingramAccountNumber === "string" ? input.ingramAccountNumber.trim().slice(0, 40) || null : null;
  const code = typeof input.storeAccountCode === "string" ? input.storeAccountCode.trim().slice(0, 40) || null : null;
  const bookshop = normalizePartnerUrl(input.bookshopOrgUrl ?? "", "bookshop.org");
  const libro = normalizePartnerUrl(input.libroFmUrl ?? "", "libro.fm");
  const row = await sqlOne<WholesaleSettings>(
    `insert into store_wholesale_settings (store_id, ingram_account_number, store_san, bookshop_org_url, libro_fm_url, updated_at)
     values ($1,$2,$3,$4,$5, now())
     on conflict (store_id) do update set
       ingram_account_number = excluded.ingram_account_number,
       store_san = excluded.store_san,
       bookshop_org_url = excluded.bookshop_org_url,
       libro_fm_url = excluded.libro_fm_url,
       updated_at = now()
     returning store_id, ingram_account_number, store_san, bookshop_org_url, libro_fm_url, updated_at`,
    [storeId, account, code, bookshop, libro],
  );
  return row!;
}

export function publicPartnerLinks(settings: WholesaleSettings) {
  return {
    bookshopOrgUrl: settings.bookshop_org_url,
    libroFmUrl: settings.libro_fm_url,
  };
}

export async function loadPublicPartnerLinks(storeId: string) {
  return runWithTenant(
    { userSub: `public-partner:${storeId}`, storeId, role: "PUBLIC" },
    async () => publicPartnerLinks(await loadWholesaleSettings(storeId)),
  );
}

export async function searchOutOfStock(storeId: string, query: string) {
  const q = query.trim();
  if (!q) return [];
  return sql<{ catalog_item_id: string; title: string; author: string | null; isbn_13: string | null }>(
    `select catalog_item_id, title, author, isbn_13
       from widget_catalog_public
      where store_id = $1 and qty_on_hand <= 0
        and (title ilike $2 or coalesce(author, '') ilike $2 or coalesce(isbn_13, '') = $3)
      limit 5`,
    [storeId, `%${q.replace(/[%_]/g, "")}%`, q.replace(/[^0-9Xx]/g, "")],
  );
}
