// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { payoutTotals, quoteBuyback, type BuybackCategory, type UsedGrade } from "../src/lib/buyback";
import { quoteTradeInBatch, type TradeInBatchLine } from "../src/lib/trade-in-batch";
import { ABEBOOKS_HEADERS, AMAZON_HEADERS, EBAY_HEADERS, abebooksCsv, amazonCsv, ebayCsv, squareCsv, squareHeaders, type CatalogExportRow } from "../src/lib/exports";
import { isbn10ToIsbn13, isValidIsbn13, normalizeScan } from "../src/lib/isbn";
import { safeCoverUrl } from "../src/lib/lookup";
import { taxHeader } from "../src/lib/money";
import { verifySquareSignature } from "../src/lib/square";
import { createHmac } from "node:crypto";

const CATEGORY: Record<string, BuybackCategory> = {
  "Hill Country & Texas History": "HILL_COUNTRY_TEXAS_HISTORY",
  "Military & Veteran Nonfiction": "MILITARY_VETERAN_NONFICTION",
  "Military/Veteran Nonfiction": "MILITARY_VETERAN_NONFICTION",
  "Military & Veteran": "MILITARY_VETERAN_NONFICTION",
  Westerns: "WESTERNS",
  "Popular Fiction / Mystery / Sci-Fi": "POPULAR_FICTION_MYSTERY_SCIFI",
  "Popular Fiction, Mystery & Sci-Fi": "POPULAR_FICTION_MYSTERY_SCIFI",
  "Classics & Literary": "CLASSICS_LITERARY",
  "Classics / Literary": "CLASSICS_LITERARY",
  "Classics & Literary Staples": "CLASSICS_LITERARY",
  "Kids & YA": "KIDS_YA",
  "Kids/YA": "KIDS_YA",
};

function dollarsToCents(value: string): number {
  return Math.round(Number(value.replace(/[$,]/g, "")) * 100);
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (ch === "," && !quoted) {
      cols.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  cols.push(current);
  return cols;
}

function parseMatrix() {
  const text = readFileSync(new URL("./fixtures/13-buyback-pricing-matrix.csv", import.meta.url), "utf8");
  const lines = text.trim().split(/\r?\n/).slice(1);
  return lines.map((line) => {
    const cols = splitCsvLine(line);
    return {
      categoryLabel: cols[0],
      grade: cols[1] as UsedGrade,
      band: dollarsToCents(cols[3]),
      shelf: dollarsToCents(cols[4]),
      sticker: cols[5],
      creditRate: Number(cols[6].replace("%", "")),
      credit: dollarsToCents(cols[7]),
      cashEligible: !cols[8].toLowerCase().startsWith("no"),
      cashRate: Number(cols[9].replace("%", "")),
      cash: dollarsToCents(cols[10]),
    };
  });
}

function sampleItem(overrides: Partial<CatalogExportRow> = {}): CatalogExportRow {
  return {
    sku: "9781416591061",
    title: "Empire of the Summer Moon",
    author: "S. C. Gwynne",
    isbn_13: "9781416591061",
    upc: null,
    item_type: "book_new",
    condition_grade: "NEW",
    retail_price_cents: 1899,
    cost_cents: 1139,
    qty_on_hand: 2,
    reorder_point: 1,
    notes: null,
    condition_notes: null,
    publisher: "Scribner",
    publication_year: 2011,
    binding: "paperback",
    online_eligible: false,
    archived_at: null,
    track_inventory_in_square: true,
    price_variable: false,
    square_item_id: "ITEM123",
    square_variation_id: "VAR123",
    is_sample: false,
    ...overrides,
  };
}

describe("ISBN", () => {
  it("converts ISBN-10 to ISBN-13", () => {
    expect(isbn10ToIsbn13("0306809427")).toBe("9780306809422");
    expect(isValidIsbn13("9780306809422")).toBe(true);
    expect(normalizeScan("0-306-80942-7").isbn13).toBe("9780306809422");
  });

  it("rejects a bad ISBN-13 check digit", () => {
    const bad = normalizeScan("9780306809423");
    expect(bad.checkDigitFailed).toBe(true);
    expect(bad.isbn13).toBeNull();
    expect(bad.kind).toBe("unknown");
  });
});

describe("buyback", () => {
  it("matches all 144 buyback matrix rows to the exact cent", () => {
    const rows = parseMatrix();
    expect(rows).toHaveLength(144);
    let matched = 0;
    for (const row of rows) {
      const category = CATEGORY[row.categoryLabel];
      expect(category, row.categoryLabel).toBeTruthy();
      const quote = quoteBuyback({ grade: row.grade, category, listCents: row.band, onHand: 0 });
      expect(quote.shelfPriceCents, `${row.categoryLabel} ${row.grade} ${row.band}`).toBe(row.shelf);
      expect(quote.creditRateBps).toBe(row.creditRate * 100);
      expect(quote.creditCents).toBe(row.credit);
      expect(quote.cashEligible).toBe(row.cashEligible);
      expect(quote.cashRateBps).toBe(row.cashRate * 100);
      expect(quote.cashCents).toBe(row.cash);
      expect(quote.sticker.label).toBe(row.sticker);
      matched += 1;
    }
    expect(matched).toBe(144);
  });

  it("pays 30 percent credit on a like-new Texas history copy", () => {
    const quote = quoteBuyback({ grade: "LN", category: "HILL_COUNTRY_TEXAS_HISTORY", listCents: 1000, onHand: 0 });
    expect(quote.shelfPriceCents).toBe(800);
    expect(quote.creditRateBps).toBe(3000);
    expect(quote.creditCents).toBe(240);
    expect(quote.accepted).toBe(true);
  });

  it("rejects a donate grade at zero", () => {
    const quote = quoteBuyback({ grade: "REJECT_DONATE", category: "OTHER", listCents: 2000, onHand: 0 });
    expect(quote.accepted).toBe(false);
    expect(quote.creditCents).toBe(0);
  });

  it("keeps cash payouts off the store-credit total", () => {
    expect(payoutTotals("CASH_EXCEPTION", [{ accepted: true, creditCents: 60, cashCents: 25 }])).toEqual({ creditCents: 0, cashCents: 25 });
    expect(payoutTotals("STORE_CREDIT", [{ accepted: true, creditCents: 60, cashCents: 25 }])).toEqual({ creditCents: 60, cashCents: 0 });
  });

  it("forces the $1 shelf when the duplicate cap is hit", () => {
    const quote = quoteBuyback({ grade: "LN", category: "HILL_COUNTRY_TEXAS_HISTORY", listCents: 1000, onHand: 2, duplicateCap: 2 });
    expect(quote.duplicateCapHit).toBe(true);
    expect(quote.shelfPriceCents).toBe(100);
    expect(quote.creditCents).toBe(30);
  });

  it("pays 2-copy and 3-copy trade-in batches the same on quote preview and commit", () => {
    const copy = (startingOnHand: number): TradeInBatchLine => ({
      grade: "LN",
      category: "HILL_COUNTRY_TEXAS_HISTORY",
      listCents: 1000,
      startingOnHand,
      accepted: true,
      isbn: "9780306809422",
      title: "Lone Star",
    });

    for (const count of [2, 3]) {
      const lines = Array.from({ length: count }, () => copy(0));
      const preview = quoteTradeInBatch(lines, 2);
      const committed = quoteTradeInBatch(lines, 2);
      const previewCredits = preview.map((quote) => quote.creditCents);
      const committedCredits = committed.map((quote) => quote.creditCents);
      expect(committedCredits).toEqual(previewCredits);
      expect(preview.map((quote) => quote.onHand)).toEqual(count === 2 ? [0, 1] : [0, 1, 2]);
      expect(previewCredits).toEqual(count === 2 ? [240, 240] : [240, 240, 30]);
      expect(payoutTotals("STORE_CREDIT", preview.map((quote) => ({ accepted: true, creditCents: quote.creditCents, cashCents: quote.cashCents }))).creditCents)
        .toBe(count === 2 ? 480 : 510);
      expect(payoutTotals("STORE_CREDIT", committed.map((quote) => ({ accepted: true, creditCents: quote.creditCents, cashCents: quote.cashCents }))).creditCents)
        .toBe(payoutTotals("STORE_CREDIT", preview.map((quote) => ({ accepted: true, creditCents: quote.creditCents, cashCents: quote.cashCents }))).creditCents);
    }

    // Live shelf count after the first intake write, plus the in-batch seen count, would underpay copy 2.
    const doubleCounted = quoteBuyback({
      grade: "LN",
      category: "HILL_COUNTRY_TEXAS_HISTORY",
      listCents: 1000,
      onHand: 1 + 1,
      duplicateCap: 2,
    });
    expect(doubleCounted.creditCents).toBe(30);
    expect(quoteTradeInBatch([copy(0), copy(0)], 2)[1].creditCents).toBe(240);
  });
});

describe("Square CSV", () => {
  it("writes the 39 Square Item Library columns", () => {
    const headers = squareHeaders("The Printed Page");
    expect(headers).toHaveLength(39);
    expect(headers[0]).toBe("Token");
    expect(headers[38]).toBe("Tax - Sales Tax (8.25%)");
    expect(taxHeader("City Tax", 700)).toBe("Tax - City Tax (7%)");
    const csv = squareCsv("The Printed Page", [
      sampleItem(),
      sampleItem({ sku: "SAMPLE", title: "Sample · Hidden", is_sample: true, square_variation_id: "SAMPLEVAR" }),
    ]);
    const lines = csv.trim().split("\n");
    expect(lines[0].split(",")).toHaveLength(39);
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith("VAR123,")).toBe(true);
    expect(lines[1]).not.toContain("ITEM123");
    expect(csv).not.toContain("Sample · Hidden");
    expect(lines[1]).toContain("9781416591061");
    expect(lines[1]).toContain("18.99");
  });
});

describe("marketplace exports", () => {
  const amazonOnly = sampleItem({
    sku: "TPP-USD-202612-0009",
    title: "To Kill a Mockingbird",
    author: "Harper Lee",
    isbn_13: "9780061120084",
    item_type: "book_used",
    condition_grade: "LN",
    retail_price_cents: 800,
    online_eligible: true,
    online_channels: ["AMZ"],
    online_status: "DRAFT_READY",
    online_sku: "TPP-AMZ-202612-0001",
    online_list_price_cents: 1499,
    estimated_online_net_cents: 824,
    cover_url: "https://covers.openlibrary.org/b/id/1-M.jpg",
    image_urls: ["https://covers.openlibrary.org/b/id/1-M.jpg"],
    qty_on_hand: 1,
  });

  it("writes Amazon, eBay, and AbeBooks template headers", () => {
    expect(amazonCsv([amazonOnly]).split("\n")[0]).toBe(AMAZON_HEADERS.join("\t"));
    expect(ebayCsv([amazonOnly]).split("\n")[0]).toBe(EBAY_HEADERS.join(","));
    expect(abebooksCsv([amazonOnly]).split("\n")[0]).toBe(ABEBOOKS_HEADERS.join("\t"));
    const amazon = amazonCsv([amazonOnly]).trim().split("\n")[1].split("\t");
    expect(amazon[0]).toBe("TPP-AMZ-202612-0001");
    expect(amazon[2]).toBe("2");
    expect(amazon[3]).toBe("14.99");
    expect(amazon[5]).toBe("1");
    expect(amazon[6]).toBe("a");
  });

  it("keeps an Amazon-only SKU out of eBay and AbeBooks files", () => {
    expect(amazonCsv([amazonOnly])).toContain("TPP-AMZ-202612-0001");
    expect(ebayCsv([amazonOnly])).not.toContain("TPP-AMZ-202612-0001");
    expect(abebooksCsv([amazonOnly])).not.toContain("TPP-AMZ-202612-0001");
  });

  it("excludes sample marketplace rows and uses cover_url for eBay photos", () => {
    const ebayItem = sampleItem({
      ...amazonOnly,
      online_channels: ["EBY"],
      online_sku: "TPP-EBY-202612-0001",
    });
    const ebay = ebayCsv([ebayItem, sampleItem({ ...ebayItem, is_sample: true, online_sku: "TPP-EBY-202612-0099" })]);
    expect(ebay).toContain("TPP-EBY-202612-0001");
    expect(ebay).toContain("https://covers.openlibrary.org/b/id/1-M.jpg");
    expect(ebay).toContain("2750");
    expect(ebay).not.toContain("TPP-EBY-202612-0099");
    const abe = abebooksCsv([sampleItem({ ...amazonOnly, online_channels: ["ABE"], online_sku: "TPP-ABE-202612-0001" })]);
    expect(abe).toContain("Fine / Near Fine");
    expect(abe.split("\n")[1]).toContain("\t");
  });
});

describe("auth isolation", () => {
  it("does not auto-enroll a signed-in viewer onto the flagship", () => {
    const source = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/insert into store_memberships/i);
    expect(source).toContain("No store membership. Create a store to continue.");
    expect(source).toContain("403");
    expect(source).toContain("That store is not available to this account.");
  });
});

describe("cover URLs and Square signatures", () => {
  it("keeps https covers and drops other schemes", () => {
    expect(safeCoverUrl("https://covers.openlibrary.org/b/id/1-M.jpg")).toContain("https://");
    expect(safeCoverUrl("javascript:alert(1)")).toBeNull();
    expect(safeCoverUrl("http://example.com/cover.jpg")).toBeNull();
  });

  it("accepts a matching Square webhook signature and rejects a mismatch", () => {
    const key = "test-signature-key";
    const url = "https://example.test/api/webhooks/square";
    const body = "{\"event_id\":\"evt_1\"}";
    const signature = createHmac("sha256", key).update(url + body).digest("base64");
    expect(verifySquareSignature(key, url, body, signature)).toBe(true);
    expect(verifySquareSignature(key, url, body, "nope")).toBe(false);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
