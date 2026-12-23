// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, requireSession } from "@/lib/auth";
import { quoteBuyback, type BuybackCategory, type UsedGrade, BUYBACK_CATEGORIES } from "@/lib/buyback";
import { sql, sqlOne } from "@/lib/db";
import { intOrNull, json, readJson, text } from "@/lib/http";
import { allocateCode, flagWishlistMatches, matchWishlists, writeLedger, yyyymm } from "@/lib/inventory";
import { isValidIsbn13 } from "@/lib/isbn";
import { safeCoverUrl } from "@/lib/lookup";

export const dynamic = "force-dynamic";

type LineInput = {
  isbn_13?: string;
  title?: string;
  author?: string;
  condition_grade?: string;
  buyback_category?: string;
  list_cents?: number;
  accepted?: boolean;
  reject_reason?: string;
  publisher?: string;
  publication_year?: number;
  binding?: string;
  cover_url?: string;
  metadata_source?: string;
};

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const batches = await sql(
    `select * from buyback_transactions where store_id = $1 order by created_at desc limit 20`,
    [session.store.id],
  );
  return json({ batches });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const lines = Array.isArray(body.lines) ? (body.lines as LineInput[]) : [];

  if (body.action === "quote") {
    const quotes = [];
    for (const line of lines) {
      const grade = (text(line.condition_grade) || "VG") as UsedGrade;
      const category = (BUYBACK_CATEGORIES.includes(line.buyback_category as BuybackCategory)
        ? line.buyback_category
        : "OTHER") as BuybackCategory;
      const isbn = text(line.isbn_13);
      const onHandRow = await sqlOne<{ n: string }>(
        `select coalesce(sum(qty_on_hand),0)::text as n from catalog_items
         where store_id = $1 and qty_on_hand > 0 and archived_at is null
           and (($2 <> '' and isbn_13 = $2) or lower(title) = lower($3))`,
        [session.store.id, isbn, text(line.title)],
      );
      const quote = quoteBuyback({
        grade,
        category,
        listCents: intOrNull(line.list_cents) ?? 1500,
        onHand: Number(onHandRow?.n ?? 0),
      });
      const wishlists = await matchWishlists(session.store.id, isbn || null, text(line.title) || null);
      quotes.push({ ...quote, onHand: Number(onHandRow?.n ?? 0), wishlists, title: text(line.title) });
    }
    return json({ quotes });
  }

  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (lines.length === 0) return json({ error: "Scan at least one book before accepting the batch." }, 400);

  const payout = text(body.payout_method) || "STORE_CREDIT";
  if (payout === "CASH_EXCEPTION" && !canApprove(session.role)) {
    return json({ error: "Cash payout needs an owner or manager approval." }, 403);
  }
  if (payout === "CASH_EXCEPTION" && body.cash_approved !== true) {
    return json({ error: "Confirm owner approval before paying cash." }, 400);
  }

  const buybackNumber = await allocateCode(
    session.store.id,
    `buyback-${yyyymm()}`,
    (n) => `BB-${yyyymm()}-${String(n).padStart(4, "0")}`,
    `select id from buyback_transactions where store_id = $1 and buyback_number = $2`,
  );
  const header = await sqlOne<{ id: string }>(
    `insert into buyback_transactions (store_id, buyback_number, seller_display_name, payout_method, cash_approved_by, handled_by)
     values ($1,$2,$3,$4,$5,$6) returning id`,
    [
      session.store.id,
      buybackNumber,
      text(body.seller_display_name) || null,
      payout,
      payout === "CASH_EXCEPTION" ? session.identity.sub : null,
      session.identity.sub,
    ],
  );
  if (!header) return json({ error: "Could not open the trade-in batch." }, 500);

  let credit = 0;
  let cash = 0;
  let acceptedCount = 0;
  let rejectedCount = 0;
  const receipts = [];

  for (const line of lines) {
    const title = text(line.title);
    if (!title) continue;
    const grade = (text(line.condition_grade) || "VG") as UsedGrade;
    const category = (BUYBACK_CATEGORIES.includes(line.buyback_category as BuybackCategory) ? line.buyback_category : "OTHER") as BuybackCategory;
    const isbn = text(line.isbn_13);
    const isbn13 = isbn && isValidIsbn13(isbn) ? isbn : null;
    const onHandRow = await sqlOne<{ n: string }>(
      `select coalesce(sum(qty_on_hand),0)::text as n from catalog_items
       where store_id = $1 and qty_on_hand > 0 and (($2::text is not null and isbn_13 = $2) or lower(title) = lower($3))`,
      [session.store.id, isbn13, title],
    );
    const quote = quoteBuyback({
      grade,
      category,
      listCents: intOrNull(line.list_cents) ?? 1500,
      onHand: Number(onHandRow?.n ?? 0),
    });
    const accepted = line.accepted !== false && quote.accepted && grade !== "REJECT_DONATE";
    const wishlists = await matchWishlists(session.store.id, isbn13, title);
    let catalogId: string | null = null;
    if (accepted) {
      const sku = await allocateCode(
        session.store.id,
        `used-${yyyymm()}`,
        (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`,
        `select id from catalog_items where store_id = $1 and sku = $2`,
      );
      const item = await sqlOne<{ id: string }>(
        `insert into catalog_items (
          store_id, item_type, sku, isbn_13, title, author, publisher, publication_year, binding, cover_url,
          condition_grade, buyback_category, sticker_tier, square_pos_sku, shelf_section, shelf_bin,
          cost_cents, retail_price_cents, trade_in_credit_cents, trade_in_cash_cents, qty_on_hand, metadata_source, price_variable
        ) values (
          $1,'book_used',$2,$3,$4,$5,$6,$7,$8,$9,
          $10,$11,$12,$13,'FLOOR-INTAKE','FLOOR-INTAKE',
          $14,$15,$16,$17,1,$18,$19
        ) returning id`,
        [
          session.store.id,
          sku,
          isbn13,
          title,
          text(line.author) || null,
          text(line.publisher) || null,
          intOrNull(line.publication_year),
          text(line.binding) || null,
          safeCoverUrl(text(line.cover_url)),
          grade,
          category,
          quote.sticker.tier,
          quote.sticker.squareSku,
          payout === "CASH_EXCEPTION" ? quote.cashCents : quote.creditCents,
          quote.shelfPriceCents,
          quote.creditCents,
          payout === "CASH_EXCEPTION" ? quote.cashCents : 0,
          text(line.metadata_source) || "manual",
          quote.shelfPriceCents > 1000,
        ],
      );
      catalogId = item?.id ?? null;
      if (catalogId) {
        await writeLedger({
          storeId: session.store.id,
          itemId: catalogId,
          delta: 1,
          after: 1,
          reason: "BUYBACK_INTAKE",
          actor: session.identity.sub,
          refTable: "buyback_transactions",
          refId: header.id,
        });
        if (wishlists.length) await flagWishlistMatches(session.store.id, catalogId, wishlists as Array<{ id: string }>);
      }
      acceptedCount += 1;
      credit += quote.creditCents;
      if (payout === "CASH_EXCEPTION") cash += quote.cashCents;
    } else {
      rejectedCount += 1;
    }
    await sql(
      `insert into buyback_lines (
        store_id, buyback_transaction_id, catalog_item_id, isbn_13, title, buyback_category, condition_grade,
        shelf_price_cents, credit_rate_bps, cash_rate_bps, trade_in_credit_cents, trade_in_cash_cents,
        on_hand_same_title, duplicate_cap_hit, accepted, reject_reason, wishlist_match_id
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        session.store.id,
        header.id,
        catalogId,
        isbn13,
        title,
        category,
        accepted ? grade : "REJECT_DONATE",
        accepted ? quote.shelfPriceCents : 0,
        accepted ? quote.creditRateBps : null,
        accepted ? quote.cashRateBps : null,
        accepted ? quote.creditCents : 0,
        accepted && payout === "CASH_EXCEPTION" ? quote.cashCents : 0,
        Number(onHandRow?.n ?? 0),
        quote.duplicateCapHit,
        accepted,
        accepted ? null : text(line.reject_reason) || "Rejected",
        (wishlists[0] as { id?: string } | undefined)?.id ?? null,
      ],
    );
    receipts.push({ title, accepted, creditCents: accepted ? quote.creditCents : 0, cashCents: accepted && payout === "CASH_EXCEPTION" ? quote.cashCents : 0, wishlists });
  }

  await sql(
    `update buyback_transactions
     set total_credit_cents = $3, total_cash_cents = $4, accepted_count = $5, rejected_count = $6
     where store_id = $1 and id = $2`,
    [session.store.id, header.id, credit, cash, acceptedCount, rejectedCount],
  );
  return json({ buybackNumber, creditCents: credit, cashCents: cash, acceptedCount, rejectedCount, receipts });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
