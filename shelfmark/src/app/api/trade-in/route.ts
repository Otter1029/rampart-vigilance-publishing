// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove, withSession } from "@/lib/auth";
import { BUYBACK_CATEGORIES, payoutTotals, type BuybackCategory, type UsedGrade } from "@/lib/buyback";
import { queryOne, sql, withTransaction } from "@/lib/db";
import { intOrNull, json, readJson, text } from "@/lib/http";
import { allocateCode, duplicateCap, flagWishlistMatches, matchWishlists, onHandCopies, writeLedger, yyyymm } from "@/lib/inventory";
import { isValidIsbn13 } from "@/lib/isbn";
import { safeCoverUrl } from "@/lib/lookup";
import { TITLE_NOT_FOUND, tradeInLineBlocked } from "@/lib/trade-in-scan";
import { quoteTradeInBatch, type TradeInBatchLine } from "@/lib/trade-in-batch";

export const dynamic = "force-dynamic";

const GRADES = new Set(["LN", "VG", "G", "A", "REJECT_DONATE"]);
const PAYOUTS = new Set(["STORE_CREDIT", "CASH_EXCEPTION"]);

type LineInput = {
  isbn_13?: string;
  title?: string;
  author?: string;
  condition_grade?: string;
  buyback_category?: string;
  list_cents?: number;
  list_price_assumed?: boolean;
  accepted?: boolean;
  reject_reason?: string;
  publisher?: string;
  publication_year?: number;
  binding?: string;
  cover_url?: string;
  metadata_source?: string;
  comp_source?: string;
  comp_price_cents?: number;
};

function parseGrade(value: unknown): UsedGrade | null {
  const grade = text(value);
  return GRADES.has(grade) ? (grade as UsedGrade) : null;
}

function parseCategory(value: unknown): BuybackCategory {
  return BUYBACK_CATEGORIES.includes(value as BuybackCategory) ? (value as BuybackCategory) : "OTHER";
}

async function snapshotBatchLines(
  storeId: string,
  lines: LineInput[],
  query?: Parameters<typeof onHandCopies>[3],
): Promise<TradeInBatchLine[]> {
  const prepared: TradeInBatchLine[] = [];
  for (const line of lines) {
    const grade = parseGrade(line.condition_grade) ?? "VG";
    const isbn = text(line.isbn_13);
    const title = text(line.title);
    const isbn13 = isbn && isValidIsbn13(isbn) ? isbn : null;
    const listCents = intOrNull(line.list_cents);
    prepared.push({
      grade,
      category: parseCategory(line.buyback_category),
      listCents: listCents ?? 0,
      startingOnHand: await onHandCopies(storeId, isbn13, title, query),
      accepted: line.accepted !== false,
      isbn: isbn13 ?? "",
      title,
      listPriceAssumed: line.list_price_assumed === true || listCents === null || listCents <= 0,
    });
  }
  return prepared;
}

export async function GET(request: Request) {
    return withSession(request, async (session) => {
    const batches = await sql(
      `select * from buyback_transactions where store_id = $1 order by created_at desc limit 20`,
      [session.store.id],
    );
    return json({ batches });
  });
}

export async function POST(request: Request) {
    return withSession(request, async (session) => {
    const body = await readJson(request);
    const lines = Array.isArray(body.lines) ? (body.lines as LineInput[]) : [];
    const cap = await duplicateCap(session.store.id);

    if (body.action === "quote") {
      const prepared = await snapshotBatchLines(session.store.id, lines);
      const priced = quoteTradeInBatch(prepared, cap);
      const quotes = [];
      for (let index = 0; index < priced.length; index += 1) {
        const line = lines[index];
        const isbn = text(line.isbn_13);
        const isbn13 = isbn && isValidIsbn13(isbn) ? isbn : null;
        const wishlists = await matchWishlists(session.store.id, isbn13, text(line.title) || null);
        quotes.push({ ...priced[index], wishlists, title: text(line.title) });
      }
      return json({ quotes });
    }

    const blocked = assertWritable(session);
    if (blocked) return blocked;
    if (lines.length === 0) return json({ error: "Scan at least one book before accepting the batch." }, 400);

    const payout = text(body.payout_method) || "STORE_CREDIT";
    if (!PAYOUTS.has(payout)) return json({ error: "Choose store credit or a cash exception." }, 400);
    if (payout === "CASH_EXCEPTION" && !canApprove(session.role)) {
      return json({ error: "Cash payout needs an owner or manager approval." }, 403);
    }
    if (payout === "CASH_EXCEPTION" && body.cash_approved !== true) {
      return json({ error: "Confirm owner approval before paying cash." }, 400);
    }

    for (const line of lines) {
      if (!text(line.title) || text(line.title) === TITLE_NOT_FOUND) return json({ error: "Enter the title before accepting this book." }, 400);
      if (!parseGrade(line.condition_grade)) return json({ error: "Each line needs a valid condition grade." }, 400);
      const isbn = text(line.isbn_13);
      if (isbn && !isValidIsbn13(isbn)) return json({ error: "ISBN-13 check digit is not valid." }, 400);
      if (line.accepted !== false && tradeInLineBlocked({ title: text(line.title), listPriceAssumed: line.list_price_assumed === true, listCents: intOrNull(line.list_cents) ?? 0 })) {
        return json({ error: "Enter a list price before accepting a book with no found price." }, 400);
      }
    }

    try {
      const result = await withTransaction(async (query) => {
        const buybackNumber = await allocateCode(
          session.store.id,
          `buyback-${yyyymm()}`,
          (n) => `BB-${yyyymm()}-${String(n).padStart(4, "0")}`,
          `select id from buyback_transactions where store_id = $1 and buyback_number = $2`,
          query,
        );
        const header = await queryOne<{ id: string }>(
          query,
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
        if (!header) throw new Error("Could not open the trade-in batch.");

        const receipts: Array<{ title: string; accepted: boolean; creditCents: number; cashCents: number; wishlists: unknown[] }> = [];
        const payoutLines: Array<{ accepted: boolean; creditCents: number; cashCents: number }> = [];
        // Snapshot shelf counts before any intake write. Adding the in-batch seen
        // count on top of a live qty_on_hand would count the same copy twice.
        const priced = quoteTradeInBatch(await snapshotBatchLines(session.store.id, lines, query), cap);
        let acceptedCount = 0;
        let rejectedCount = 0;

        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index];
          const title = text(line.title);
          const grade = parseGrade(line.condition_grade) as UsedGrade;
          const category = parseCategory(line.buyback_category);
          const isbn = text(line.isbn_13);
          const isbn13 = isbn && isValidIsbn13(isbn) ? isbn : null;
          const quote = priced[index];
          const onHand = quote.onHand;
          const accepted = line.accepted !== false && quote.accepted && grade !== "REJECT_DONATE";
          if (accepted && payout === "CASH_EXCEPTION" && !quote.cashEligible) {
            throw Object.assign(new Error("Cash is only available for owner-approved comps of $25 or more."), { status: 400 });
          }
          const wishlists = await matchWishlists(session.store.id, isbn13, title, query);
          let catalogId: string | null = null;
          const lineCredit = accepted && payout !== "CASH_EXCEPTION" ? quote.creditCents : 0;
          const lineCash = accepted && payout === "CASH_EXCEPTION" ? quote.cashCents : 0;
          if (accepted) {
            const sku = await allocateCode(
              session.store.id,
              `used-${yyyymm()}`,
              (n) => `TPP-USD-${yyyymm()}-${String(n).padStart(4, "0")}`,
              `select id from catalog_items where store_id = $1 and sku = $2`,
              query,
            );
            const item = await queryOne<{ id: string }>(
              query,
              `insert into catalog_items (
                store_id, item_type, sku, isbn_13, title, author, publisher, publication_year, binding, cover_url, image_urls,
                condition_grade, buyback_category, sticker_tier, square_pos_sku, shelf_section, shelf_bin,
                cost_cents, retail_price_cents, trade_in_credit_cents, trade_in_cash_cents, qty_on_hand, metadata_source, price_variable
              ) values (
                $1,'book_used',$2,$3,$4,$5,$6,$7,$8,$9,$10,
                $11,$12,$13,$14,'FLOOR-INTAKE','FLOOR-INTAKE',
                $15,$16,$17,$18,1,$19,$20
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
                safeCoverUrl(text(line.cover_url)) ? [safeCoverUrl(text(line.cover_url))] : [],
                grade,
                category,
                quote.sticker.tier,
                quote.sticker.squareSku,
                payout === "CASH_EXCEPTION" ? quote.cashCents : quote.creditCents,
                quote.shelfPriceCents,
                lineCredit,
                lineCash,
                text(line.metadata_source) || "manual",
                quote.shelfPriceCents > 1000,
              ],
            );
            catalogId = item?.id ?? null;
            if (!catalogId) throw new Error("Could not intake the used copy.");
            await writeLedger({
              storeId: session.store.id,
              itemId: catalogId,
              delta: 1,
              after: 1,
              reason: "BUYBACK_INTAKE",
              actor: session.identity.sub,
              refTable: "buyback_transactions",
              refId: header.id,
            }, query);
            if (wishlists.length) await flagWishlistMatches(session.store.id, catalogId, wishlists as Array<{ id: string }>, query);
            acceptedCount += 1;
          } else {
            rejectedCount += 1;
          }
          await query(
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
              lineCredit,
              lineCash,
              onHand,
              quote.duplicateCapHit,
              accepted,
              accepted ? null : text(line.reject_reason) || "Rejected",
              (wishlists[0] as { id?: string } | undefined)?.id ?? null,
            ],
          );
          await query(
            `insert into trade_in_items (store_id, isbn13, title, comp_source, comp_price_cents, comp_checked_at)
             values ($1,$2,$3,$4,$5, case when $4::text is null then null else now() end)`,
            [session.store.id, isbn13, title, text(line.comp_source) || null, intOrNull(line.comp_price_cents)],
          );
          payoutLines.push({ accepted, creditCents: quote.creditCents, cashCents: quote.cashCents });
          receipts.push({ title, accepted, creditCents: lineCredit, cashCents: lineCash, wishlists });
        }

        const totals = payoutTotals(payout, payoutLines);
        await query(
          `update buyback_transactions
           set total_credit_cents = $3, total_cash_cents = $4, accepted_count = $5, rejected_count = $6
           where store_id = $1 and id = $2`,
          [session.store.id, header.id, totals.creditCents, totals.cashCents, acceptedCount, rejectedCount],
        );
        return { buybackNumber, creditCents: totals.creditCents, cashCents: totals.cashCents, acceptedCount, rejectedCount, receipts };
      });
      return json(result);
    } catch (error) {
      const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
      const message = error instanceof Error ? error.message : "Could not accept the batch.";
      if (status === 400) return json({ error: message }, 400);
      return json({ error: "Could not accept the batch." }, 500);
    }
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
