// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withSession } from "@/lib/auth";
import { sql } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { normalizeScan } from "@/lib/isbn";
import { duplicateCap, matchWishlists } from "@/lib/inventory";
import { lookupIsbnReport, lookupMissNote } from "@/lib/lookup";
import { loadSquareConfig } from "@/lib/square";
import { quoteBuyback, suggestCategory, type UsedGrade } from "@/lib/buyback";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const body = await readJson(request);
    const code = text(body.code);
    if (!code || code.length > 64) return json({ error: "Enter or scan a barcode, ISBN, UPC, PLU, or SKU." }, 400);
    const normalized = normalizeScan(code);
    if (normalized.checkDigitFailed) return json({ error: "ISBN check digit failed. Check the barcode and scan again." }, 400);
    const local = await sql(
      `select * from catalog_items
       where store_id = $1 and archived_at is null
         and (sku = $2 or isbn_13 = $3 or upc = $4 or plu = $5 or isbn_10 = $6)
       order by qty_on_hand desc, created_at desc
       limit 12`,
      [session.store.id, normalized.lookup, normalized.isbn13, normalized.upc, normalized.kind === "plu" ? normalized.lookup : null, normalized.isbn10],
    );
    let metadata = null;
    let metadataNote: string | null = null;
    if (normalized.isbn13) {
      const square = await loadSquareConfig(session.store.id);
      const report = await lookupIsbnReport(normalized.isbn13, square.googleBooksKey);
      metadata = report.metadata;
      const localTitle = (local[0] as { title?: string } | undefined)?.title ?? null;
      metadataNote = lookupMissNote(normalized.isbn13, report, localTitle);
    } else if (!local.length) {
      metadataNote = "That code is not in this store, and it is not an ISBN that Open Library or Google Books can look up.";
    } else {
      metadataNote = `Found in this store: ${(local[0] as { title?: string }).title ?? normalized.lookup}.`;
    }
    const title = (local[0] as { title?: string } | undefined)?.title ?? metadata?.title ?? null;
    const onHand = await sql<{ n: string }>(
      `select coalesce(sum(qty_on_hand),0)::text as n from catalog_items
       where store_id = $1 and archived_at is null and qty_on_hand > 0
         and (($2::text is not null and isbn_13 = $2) or ($3::text is not null and lower(title) = lower($3)))`,
      [session.store.id, normalized.isbn13, title],
    );
    const wishlists = await matchWishlists(session.store.id, normalized.isbn13, title);
    const listCents = metadata?.list_price_cents ?? (local[0] as { retail_price_cents?: number } | undefined)?.retail_price_cents ?? 0;
    const category = suggestCategory(title ?? "", metadata?.category);
    const quote = quoteBuyback({
      grade: "VG",
      category,
      listCents,
      onHand: Number(onHand[0]?.n ?? 0),
      duplicateCap: await duplicateCap(session.store.id),
      listPriceAssumed: metadata?.list_price_cents == null && !(local[0] as { retail_price_cents?: number } | undefined)?.retail_price_cents,
    });
    if (session.identity.stage !== "preview") {
      await sql(`insert into scan_events (store_id, code, title, result) values ($1,$2,$3,$4)`, [
        session.store.id,
        normalized.lookup,
        title,
        local.length ? "local" : metadata ? "remote" : "not_found",
      ]);
    }
    const recent = await sql(`select code, title, result, created_at from scan_events where store_id = $1 order by created_at desc limit 12`, [
      session.store.id,
    ]);
    return json({
      normalized,
      local,
      metadata,
      metadataNote,
      onHand: Number(onHand[0]?.n ?? 0),
      wishlists,
      suggestedCategory: category,
      previewQuote: quote,
      recent,
      grades: ["LN", "VG", "G", "A", "REJECT_DONATE"] satisfies UsedGrade[],
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
