// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { quoteBuyback } from "../src/lib/buyback";
import { normalizeScan } from "../src/lib/isbn";
import { NON_BOOK_BARCODE_MESSAGE, TITLE_NOT_FOUND, tradeInLineBlocked, tradeInScanDecision } from "../src/lib/trade-in-scan";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";

describe("trade-in phone barcode handling", () => {
  it("rejects the iPhone EAN 8786260273607 when it is not in the store", () => {
    const normalized = normalizeScan("8786260273607");
    expect(normalized.kind).toBe("ean");
    expect(normalized.isbn13).toBeNull();
    expect(tradeInScanDecision({ isbn13: normalized.isbn13, localCount: 0 })).toBe("reject");
    expect(NON_BOOK_BARCODE_MESSAGE).toContain("978 or 979");
    expect(NON_BOOK_BARCODE_MESSAGE).toContain("enter the title by hand");
  });

  it("keeps a store SKU, UPC, or PLU match working", () => {
    expect(tradeInScanDecision({ isbn13: null, localCount: 1 })).toBe("local");
    expect(normalizeScan("COF-DRIP-12").kind).toBe("sku");
    expect(normalizeScan("012000001291").kind).toBe("upc");
    expect(normalizeScan("4011").kind).toBe("plu");
  });

  it("does not quote or accept an assumed list price", () => {
    const quote = quoteBuyback({
      grade: "VG",
      category: "CLASSICS_LITERARY",
      listCents: 0,
      onHand: 0,
      listPriceAssumed: true,
    });
    expect(quote.accepted).toBe(false);
    expect(quote.shelfPriceCents).toBe(0);
    expect(quote.creditCents).toBe(0);
    expect(quote.cashCents).toBe(0);
    expect(quote.note).toContain("List price not found");
    expect(quote.note).not.toContain("$15.00");
    expect(tradeInLineBlocked({ title: TITLE_NOT_FOUND, listPriceAssumed: true, listCents: 0 })).toBe(true);
    expect(tradeInLineBlocked({ title: "Pride and Prejudice", listPriceAssumed: false, listCents: 1600 })).toBe(false);
  });

  it("looks up a matching store SKU and leaves an unmatched EAN without a local row", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ('user:dev', $1, 'OWNER', 'Dev Viewer')
       on conflict (user_sub, store_id) do nothing`,
      [store!.id],
    );
    const { POST } = await import("../src/app/api/lookup/route");
    const headers = {
      "content-type": "application/json",
      origin: "http://127.0.0.1:43123",
      host: "127.0.0.1:43123",
      "x-cypressbound-csrf": "cypressbound",
    };
    const sku = await POST(new Request("http://127.0.0.1:43123/api/lookup?store=the-printed-page-ingram", {
      method: "POST",
      headers,
      body: JSON.stringify({ code: "COF-DRIP-12" }),
    }));
    expect(sku.status, await sku.clone().text()).toBe(200);
    const skuBody = await sku.json() as { local: Array<{ sku: string; title: string }> };
    expect(skuBody.local[0]?.sku).toBe("COF-DRIP-12");

    const upc = await POST(new Request("http://127.0.0.1:43123/api/lookup?store=the-printed-page-ingram", {
      method: "POST",
      headers,
      body: JSON.stringify({ code: "012000001291" }),
    }));
    expect(upc.status, await upc.clone().text()).toBe(200);
    const upcBody = await upc.json() as { local: Array<{ upc: string | null; sku: string }> };
    expect(upcBody.local[0]?.sku).toBe("DRK-WTR-20");

    const ean = await POST(new Request("http://127.0.0.1:43123/api/lookup?store=the-printed-page-ingram", {
      method: "POST",
      headers,
      body: JSON.stringify({ code: "8786260273607" }),
    }));
    expect(ean.status, await ean.clone().text()).toBe(200);
    const eanBody = await ean.json() as { local: unknown[]; metadata: unknown; normalized: { isbn13: string | null; kind: string } };
    expect(eanBody.normalized.kind).toBe("ean");
    expect(eanBody.normalized.isbn13).toBeNull();
    expect(eanBody.local).toEqual([]);
    expect(eanBody.metadata).toBeNull();
  });
});
