// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession } from "@/lib/auth";
import { estimateOnlineNet } from "@/lib/buyback";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, json, readJson, text } from "@/lib/http";
import { allocateCode, flagWishlistMatches, matchWishlists, writeLedger, yyyymm } from "@/lib/inventory";
import { isValidIsbn13, normalizeScan } from "@/lib/isbn";
import { safeCoverUrl } from "@/lib/lookup";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const type = url.searchParams.get("type") ?? "";
  const online = url.searchParams.get("online") === "1";
  const rows = await sql(
    `select * from catalog_items
     where store_id = $1 and archived_at is null
       and ($2 = '' or item_type = $2)
       and ($3 = false or online_eligible = true)
       and ($4 = '' or title ilike $5 or coalesce(author,'') ilike $5 or sku ilike $5 or coalesce(isbn_13,'') ilike $5 or coalesce(upc,'') ilike $5)
     order by updated_at desc
     limit 300`,
    [session.store.id, type, online, q, `%${q}%`],
  );
  return json({ items: rows });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const itemType = text(body.item_type) || "book_new";
  const title = text(body.title);
  if (!title) return json({ error: "Title is required." }, 400);
  const scan = text(body.code) ? normalizeScan(text(body.code)) : null;
  let isbn13 = text(body.isbn_13) || scan?.isbn13 || null;
  if (isbn13 && !isValidIsbn13(isbn13)) return json({ error: "ISBN-13 check digit is not valid." }, 400);
  if (!itemType.startsWith("book_")) isbn13 = null;
  const condition = text(body.condition_grade) || (itemType === "book_new" ? "NEW" : itemType === "book_used" ? "VG" : "");
  if (itemType === "book_used" && (!condition || condition === "NEW")) return json({ error: "Used books need a used condition grade." }, 400);

  let sku = text(body.sku);
  if (!sku) {
    if (itemType === "book_used") {
      sku = await allocateCode(
        session.store.id,
        `used-${yyyymm()}`,
        (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`,
        `select id from catalog_items where store_id = $1 and sku = $2`,
      );
    } else if (isbn13) sku = isbn13;
    else if (scan?.upc) sku = scan.upc;
    else sku = `SKU-${Date.now()}`;
  }

  const qty = Math.max(0, intOrNull(body.qty_on_hand) ?? (itemType === "book_used" ? 1 : 1));
  const retail = intOrNull(body.retail_price_cents);
  const onlineEligible = body.online_eligible === true;
  let estimated = intOrNull(body.estimated_online_net_cents);
  if (onlineEligible) {
    estimated = estimated ?? (retail === null ? null : estimateOnlineNet(retail));
    if (estimated === null || estimated < 800) {
      return json({ error: "Online sale needs an estimated net of at least $8.00 after fees and postage." }, 400);
    }
  }

  try {
    const row = await sqlOne<{ id: string; qty_on_hand: number }>(
      `insert into catalog_items (
        store_id, item_type, sku, isbn_13, isbn_10, upc, title, subtitle, author, publisher, publication_year, binding,
        cover_url, category, condition_grade, buyback_category, shelf_section, shelf_bin, cost_cents, retail_price_cents,
        qty_on_hand, online_eligible, estimated_online_net_cents, online_status, metadata_source, notes, condition_notes, is_sample
      ) values (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
        $13,$14,$15,$16,$17,$18,$19,$20,
        $21,$22,$23,$24,$25,$26,$27,false
      ) returning id, qty_on_hand`,
      [
        session.store.id,
        itemType,
        sku,
        isbn13,
        scan?.isbn10 ?? null,
        text(body.upc) || scan?.upc || null,
        title,
        text(body.subtitle) || null,
        text(body.author) || null,
        text(body.publisher) || null,
        intOrNull(body.publication_year),
        text(body.binding) || null,
        safeCoverUrl(text(body.cover_url)),
        text(body.category) || null,
        condition || null,
        text(body.buyback_category) || null,
        text(body.shelf_section) || null,
        text(body.shelf_bin) || null,
        intOrNull(body.cost_cents),
        retail,
        qty,
        onlineEligible,
        onlineEligible ? estimated : null,
        onlineEligible ? "FLAGGED_FOR_DRAFT" : "IN_STORE_ONLY",
        text(body.metadata_source) || "manual",
        text(body.notes) || null,
        text(body.condition_notes) || null,
      ],
    );
    if (!row) return json({ error: "Could not save the item." }, 500);
    if (qty > 0) {
      await writeLedger({
        storeId: session.store.id,
        itemId: row.id,
        delta: qty,
        after: qty,
        reason: "ADJUSTMENT",
        actor: session.identity.sub,
        notes: "Floor intake",
      });
    }
    const matches = await matchWishlists(session.store.id, isbn13, title);
    if (matches.length && qty > 0) await flagWishlistMatches(session.store.id, row.id, matches as Array<{ id: string }>);
    return json({ item: row, wishlists: matches });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Save failed";
    if (message.includes("catalog_items_store_id_sku_key") || message.includes("duplicate")) {
      return json({ error: "That SKU is already in this store. Open the existing item or add a used copy with its own SKU." }, 409);
    }
    return json({ error: "Could not save the item." }, 500);
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
