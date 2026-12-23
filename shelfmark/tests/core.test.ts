// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { quoteBuyback } from "../src/lib/buyback";
import { squareCsv, squareHeaders } from "../src/lib/exports";
import { isbn10ToIsbn13, isValidIsbn13, normalizeScan } from "../src/lib/isbn";
import { safeCoverUrl } from "../src/lib/lookup";
import { verifySquareSignature } from "../src/lib/square";
import { createHmac } from "node:crypto";

describe("ISBN", () => {
  it("converts ISBN-10 to ISBN-13", () => {
    expect(isbn10ToIsbn13("0306809427")).toBe("9780306809422");
    expect(isValidIsbn13("9780306809422")).toBe(true);
    expect(normalizeScan("0-306-80942-7").isbn13).toBe("9780306809422");
  });
});

describe("buyback", () => {
  it("pays 30 percent credit on a like-new Texas history copy", () => {
    const quote = quoteBuyback({ grade: "LN", category: "HILL_COUNTRY_TEXAS_HISTORY", listCents: 1000, onHand: 0 });
    expect(quote.creditRateBps).toBe(3000);
    expect(quote.creditCents).toBe(Math.round(quote.shelfPriceCents * 0.3));
    expect(quote.accepted).toBe(true);
  });

  it("rejects a donate grade at zero", () => {
    const quote = quoteBuyback({ grade: "REJECT_DONATE", category: "OTHER", listCents: 2000, onHand: 0 });
    expect(quote.accepted).toBe(false);
    expect(quote.creditCents).toBe(0);
  });
});

describe("Square CSV", () => {
  it("writes the 39 Square Item Library columns", () => {
    const headers = squareHeaders("The Printed Page");
    expect(headers).toHaveLength(39);
    expect(headers[0]).toBe("Token");
    expect(headers[38]).toBe("Tax - Sales Tax (8.25%)");
    const csv = squareCsv("The Printed Page", [{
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
      square_item_id: null,
    }]);
    const lines = csv.trim().split("\n");
    expect(lines[0].split(",")).toHaveLength(39);
    expect(lines[1]).toContain("9781416591061");
    expect(lines[1]).toContain("18.99");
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
