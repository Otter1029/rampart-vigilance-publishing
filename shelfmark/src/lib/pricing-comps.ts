// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { isValidIsbn13 } from "./isbn";
import { quoteBuyback, type BuybackCategory, type UsedGrade } from "./buyback";
import { estimateOnlineNet } from "./buyback";
import { loadSquareConfig } from "./square";

export type PricingComp = {
  source: string;
  price_cents: number | null;
  url: string | null;
};

export type PricingCompAdapter = {
  source: string;
  fetch(isbn13: string): Promise<PricingComp | null>;
};

async function getJson(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" }, cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGoogleBooksComp(isbn13: string, googleKey?: string | null): Promise<PricingComp | null> {
  const params = new URLSearchParams({ q: `isbn:${isbn13}` });
  const key = googleKey?.trim() || "";
  if (key) params.set("key", key);
  const payload = await getJson(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`) as { items?: Array<{ saleInfo?: { listPrice?: { amount?: number }; retailPrice?: { amount?: number } } }> } | null;
  const sale = payload?.items?.[0]?.saleInfo;
  const amount = sale?.listPrice?.amount ?? sale?.retailPrice?.amount;
  if (typeof amount !== "number") return { source: "google_books", price_cents: null, url: `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}` };
  return { source: "google_books", price_cents: Math.round(amount * 100), url: `https://books.google.com/books?vid=ISBN${isbn13}` };
}

export const googleBooksAdapter: PricingCompAdapter = {
  source: "google_books",
  async fetch(isbn13) {
    return fetchGoogleBooksComp(isbn13);
  },
};

export const openLibraryAdapter: PricingCompAdapter = {
  source: "open_library",
  async fetch(isbn13) {
    const payload = await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`) as Record<string, unknown> | null;
    if (!payload?.[`ISBN:${isbn13}`]) return null;
    return { source: "open_library", price_cents: null, url: `https://openlibrary.org/isbn/${isbn13}` };
  },
};

export const pricingAdapters: PricingCompAdapter[] = [googleBooksAdapter, openLibraryAdapter];

export function marketplacePills(isbn13: string) {
  return [
    { label: "Amazon", url: `https://www.amazon.com/s?k=${isbn13}` },
    { label: "AbeBooks", url: `https://www.abebooks.com/servlet/SearchResults?isbn=${isbn13}` },
    { label: "eBay Sold", url: `https://www.ebay.com/sch/i.html?_nkw=${isbn13}&LH_Sold=1&LH_Complete=1` },
    { label: "ThriftBooks", url: `https://www.thriftbooks.com/browse/?b.search=${isbn13}` },
    { label: "BookFinder", url: `https://www.bookfinder.com/search/?isbn=${isbn13}&mode=isbn&st=sr&ac=qr` },
  ];
}

export async function lookupComps(storeId: string, isbn: string) {
  const isbn13 = isbn.replace(/[^0-9Xx]/g, "");
  if (!isValidIsbn13(isbn13)) return null;
  const cached = await sql<PricingComp & { fetched_at: string }>(
    `select source, price_cents, url, fetched_at::text from isbn_market_comps
     where store_id = $1 and isbn13 = $2 and expires_at > now()`,
    [storeId, isbn13],
  );
  if (cached.length === 0) {
    const square = await loadSquareConfig(storeId);
    for (const adapter of pricingAdapters) {
      const comp = adapter.source === "google_books"
        ? await fetchGoogleBooksComp(isbn13, square.googleBooksKey)
        : await adapter.fetch(isbn13);
      if (!comp) continue;
      await sql(
        `insert into isbn_market_comps (store_id, isbn13, source, price_cents, url, fetched_at, expires_at)
         values ($1,$2,$3,$4,$5, now(), now() + interval '24 hours')
         on conflict (store_id, isbn13, source) do update
           set price_cents = excluded.price_cents, url = excluded.url, fetched_at = now(), expires_at = now() + interval '24 hours'`,
        [storeId, isbn13, comp.source, comp.price_cents, comp.url],
      );
    }
  }
  const rows = await sql<PricingComp>(
    `select source, price_cents, url from isbn_market_comps where store_id = $1 and isbn13 = $2 and expires_at > now()`,
    [storeId, isbn13],
  );
  const priced = rows.find((row) => row.price_cents && row.price_cents > 0);
  return { isbn13, comps: rows, pills: marketplacePills(isbn13), suggested_list_cents: priced?.price_cents ?? null };
}

export function recalcFromComp(input: { priceCents: number; grade?: UsedGrade; category?: BuybackCategory; onHand?: number }) {
  const market = quoteBuyback({
    grade: input.grade ?? "VG",
    category: input.category ?? "OTHER",
    listCents: input.priceCents,
    onHand: 0,
    listPriceAssumed: false,
  });
  const buyback = quoteBuyback({
    grade: input.grade ?? "VG",
    category: input.category ?? "OTHER",
    listCents: input.priceCents,
    onHand: input.onHand ?? 0,
    listPriceAssumed: false,
  });
  return {
    suggested_resale_cents: market.shelfPriceCents,
    trade_in_credit_cents: buyback.creditCents,
    online_eligible: estimateOnlineNet(market.shelfPriceCents) >= 800,
    list_price_assumed: false,
    duplicate_cap_hit: buyback.duplicateCapHit,
    duplicate_cap_note: buyback.duplicateCapHit
      ? `Manual comp saved. Duplicate cap is a buying rule: with ${input.onHand ?? 0} already on hand, a new copy is accepted only at the $1.00 tier.`
      : null,
  };
}

export async function recordManualComp(storeId: string, isbn13: string, source: string, priceCents: number) {
  await sql(
    `insert into isbn_market_comps (store_id, isbn13, source, price_cents, url, fetched_at, expires_at)
     values ($1,$2,$3,$4,null, now(), now() + interval '24 hours')
     on conflict (store_id, isbn13, source) do update
       set price_cents = excluded.price_cents, fetched_at = now(), expires_at = now() + interval '24 hours'`,
    [storeId, isbn13, source, priceCents],
  );
  await sql(
    `insert into trade_in_items (store_id, isbn13, comp_source, comp_price_cents, comp_checked_at)
     values ($1,$2,$3,$4, now())`,
    [storeId, isbn13, source, priceCents],
  );
  return sqlOne(`select isbn13, comp_source, comp_price_cents, comp_checked_at from trade_in_items where store_id = $1 and isbn13 = $2 order by created_at desc limit 1`, [storeId, isbn13]);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
