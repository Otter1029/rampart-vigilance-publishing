// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { quoteBuyback, type BuybackCategory, type BuybackQuote, type UsedGrade } from "./buyback";

export type TradeInBatchLine = {
  grade: UsedGrade;
  category: BuybackCategory;
  listCents: number;
  startingOnHand: number;
  accepted: boolean;
  isbn: string;
  title: string;
  listPriceAssumed?: boolean;
};

export type TradeInBatchQuote = BuybackQuote & { onHand: number };

function sameCopy(a: { isbn: string; title: string }, b: { isbn: string; title: string }): boolean {
  if (a.isbn && b.isbn) return a.isbn === b.isbn;
  return a.title.toLowerCase() === b.title.toLowerCase();
}

/** Copies already on the shelf, plus earlier accepted copies of the same title in this batch. */
export function onHandBeforeLine(startingOnHand: number, priorAcceptedInBatch: number): number {
  return startingOnHand + priorAcceptedInBatch;
}

export function quoteTradeInBatch(lines: TradeInBatchLine[], duplicateCap: number): TradeInBatchQuote[] {
  const seen: Array<{ isbn: string; title: string }> = [];
  return lines.map((line) => {
    const priorAcceptedInBatch = seen.filter((row) => sameCopy(row, line)).length;
    const onHand = onHandBeforeLine(line.startingOnHand, priorAcceptedInBatch);
    const quote = quoteBuyback({
      grade: line.grade,
      category: line.category,
      listCents: line.listCents,
      onHand,
      duplicateCap,
      listPriceAssumed: line.listPriceAssumed,
    });
    const accepted = line.accepted && quote.accepted && line.grade !== "REJECT_DONATE";
    if (accepted) seen.push({ isbn: line.isbn, title: line.title });
    return { ...quote, onHand };
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
