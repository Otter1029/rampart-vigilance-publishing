// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const NON_BOOK_BARCODE_MESSAGE =
  "That code is not a book barcode. Scan the 978 or 979 barcode on the book, or enter the title by hand if the book has no barcode.";

export const TITLE_NOT_FOUND = "Title not found";

export function tradeInScanDecision(input: { isbn13: string | null; localCount: number }): "isbn" | "local" | "reject" {
  if (input.isbn13) return "isbn";
  if (input.localCount > 0) return "local";
  return "reject";
}

export function tradeInLineBlocked(input: { title: string; listPriceAssumed: boolean; listCents: number }): boolean {
  const title = input.title.trim();
  return !title || title === TITLE_NOT_FOUND || input.listPriceAssumed || input.listCents <= 0;
}
