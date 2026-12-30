// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, withSession } from "@/lib/auth";
import { estimateOnlineNet } from "@/lib/buyback";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, json, readJson, text } from "@/lib/http";
import { adjustQuantity, allocateCode, allocateOnlineSku, flagWishlistMatches, matchWishlists, writeLedger, yyyymm } from "@/lib/inventory";
import { normalizeScan } from "@/lib/isbn";
import { safeCoverUrl } from "@/lib/lookup";

export const dynamic = "force-dynamic";

const CHANNELS = new Set(["AMZ", "EBY", "ABE"]);

export async function GET(request: Request) {
    return withSession(request, async (session) => {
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
  });
}

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    const body = await readJson(request);
    const itemType = text(body.item_type) || "book_new";
    const title = text(body.title);
    if (!title) return json({ error: "Title is required." }, 400);
    const scan = text(body.code) ? normalizeScan(text(body.code)) : null;
    if (scan?.checkDigitFailed) return json({ error: "ISBN check digit failed. Check the barcode and scan again." }, 400);
    let isbn13 = text(body.isbn_13) || scan?.isbn13 || null;
    if (isbn13) {
      const normalized = normalizeScan(isbn13);
      if (normalized.checkDigitFailed || !normalized.isbn13) return json({ error: "ISBN-13 check digit is not valid." }, 400);
      isbn13 = normalized.isbn13;
    }
    if (!itemType.startsWith("book_")) isbn13 = null;
    const condition = text(body.condition_grade) || (itemType === "book_new" ? "NEW" : itemType === "book_used" ? "VG" : "");
    if (itemType === "book_used" && (!condition || condition === "NEW")) return json({ error: "Used books need a used condition grade." }, 400);
    if (condition && !["NEW", "LN", "VG", "G", "A", "REJECT_DONATE"].includes(condition)) {
      return json({ error: "Unknown condition grade." }, 400);
    }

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

    const qty = Math.max(0, intOrNull(body.qty_on_hand) ?? 1);
    const upc = text(body.upc) || scan?.upc || null;
    const separateCopy = body.separate_copy === true;
    if (separateCopy && (itemType === "book_used" || !sku || sku === isbn13 || sku === upc)) {
      sku = await allocateCode(
        session.store.id,
        `copy-${yyyymm()}`,
        (n) => `TPP-COPY-${yyyymm()}-${String(n).padStart(4, "0")}`,
        `select id from catalog_items where store_id = $1 and sku = $2`,
      );
    }
    if (!separateCopy) {
      const existing = await sqlOne<{ id: string; qty_on_hand: number; title: string; sku: string }>(
        `select id, qty_on_hand, title, sku from catalog_items
         where store_id = $1 and archived_at is null
           and (sku = $2 or ($3::text is not null and isbn_13 = $3) or ($4::text is not null and upc = $4))
         order by qty_on_hand desc, created_at desc
         limit 1`,
        [session.store.id, sku, isbn13, upc],
      );
      if (existing && body.confirm_add_stock !== true) {
        return json({
          error: "Already in inventory — Edit or add stock (+1).",
          code: "ALREADY_IN_INVENTORY",
          item: existing,
        }, 409);
      }
      if (existing && body.confirm_add_stock === true) {
        const next = await adjustQuantity(session.store.id, existing.id, qty || 1);
        if (next === null) return json({ error: "Could not add to the existing item." }, 400);
        await writeLedger({
          storeId: session.store.id,
          itemId: existing.id,
          delta: qty || 1,
          after: next,
          reason: "ADJUSTMENT",
          actor: session.identity.sub,
          notes: "Added stock to the existing item",
        });
        const item = await sqlOne(`select * from catalog_items where store_id = $1 and id = $2`, [session.store.id, existing.id]);
        return json({ item, incremented: true });
      }
    }

    const retail = intOrNull(body.retail_price_cents);
    const onlineEligible = body.online_eligible === true;
    const channel = text(body.online_channel).toUpperCase();
    let estimated = intOrNull(body.estimated_online_net_cents);
    let onlineSku: string | null = null;
    const onlinePrice = intOrNull(body.online_list_price_cents) ?? retail;
    if (onlineEligible) {
      if (!CHANNELS.has(channel)) return json({ error: "Choose one online channel: Amazon, eBay, or AbeBooks." }, 400);
      estimated = estimated ?? (onlinePrice === null ? null : estimateOnlineNet(onlinePrice));
      if (estimated === null || estimated < 800) {
        return json({ error: "Online sale needs an estimated net of at least $8.00 after fees and postage." }, 400);
      }
      if (onlinePrice === null) return json({ error: "Set an online list price before marking the item eligible." }, 400);
      onlineSku = await allocateOnlineSku(session.store.id, channel as "AMZ" | "EBY" | "ABE");
    }

    const cover = safeCoverUrl(text(body.cover_url));
    try {
      const row = await sqlOne<{ id: string; qty_on_hand: number; title: string }>(
        `insert into catalog_items (
          store_id, item_type, sku, isbn_13, isbn_10, upc, title, subtitle, author, publisher, publication_year, binding,
          cover_url, image_urls, category, condition_grade, buyback_category, shelf_section, shelf_bin, cost_cents, retail_price_cents,
          qty_on_hand, online_eligible, online_channels, estimated_online_net_cents, online_status, online_sku, online_list_price_cents,
          metadata_source, notes, condition_notes, is_sample
        ) values (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
          $13,$14,$15,$16,$17,$18,$19,$20,$21,
          $22,$23,$24,$25,$26,$27,$28,
          $29,$30,$31,false
        ) returning *`,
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
          cover,
          cover ? [cover] : [],
          text(body.category) || null,
          condition || null,
          text(body.buyback_category) || null,
          text(body.shelf_section) || null,
          text(body.shelf_bin) || null,
          intOrNull(body.cost_cents),
          retail,
          qty,
          onlineEligible,
          onlineEligible ? [channel] : [],
          onlineEligible ? estimated : null,
          onlineEligible ? "DRAFT_READY" : "IN_STORE_ONLY",
          onlineSku,
          onlineEligible ? onlinePrice : null,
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
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
