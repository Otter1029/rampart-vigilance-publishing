// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupIsbn, lookupIsbnReport, lookupMissNote } from "../src/lib/lookup";
import { fetchGoogleBooksComp } from "../src/lib/pricing-comps";

const ISBN = "9780141439518";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ISBN metadata sources", () => {
  it("uses Open Library when Google Books returns HTTP 429", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("openlibrary.org")) {
        return new Response(JSON.stringify({
          [`ISBN:${ISBN}`]: { title: "Pride and Prejudice", authors: [{ name: "Jane Austen" }] },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("rate limited", { status: 429 });
    }));

    const metadata = await lookupIsbn(ISBN);
    expect(metadata?.title).toBe("Pride and Prejudice");
    expect(metadata?.metadata_source).toBe("open_library");
    expect(metadata?.list_price_cents).toBeNull();
  });

  it("fills only the missing Open Library price from Google Books using the store key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("openlibrary.org")) {
        return new Response(JSON.stringify({
          [`ISBN:${ISBN}`]: { title: "Pride and Prejudice", authors: [{ name: "Jane Austen" }] },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      expect(url).toContain("key=store-saved-key");
      return new Response(JSON.stringify({
        items: [{ volumeInfo: { title: "Different Google Title" }, saleInfo: { listPrice: { amount: 18.5 } } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const metadata = await lookupIsbn(ISBN, "store-saved-key");
    expect(metadata?.title).toBe("Pride and Prejudice");
    expect(metadata?.metadata_source).toBe("open_library");
    expect(metadata?.list_price_cents).toBe(1850);
  });

  it("explains a miss when Open Library is empty and Google Books is rate-limited", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("openlibrary.org")) {
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("rate limited", { status: 429 });
    }));

    const report = await lookupIsbnReport(ISBN);
    expect(report.metadata).toBeNull();
    expect(report.openLibrary).toBe("miss");
    expect(report.googleBooks).toBe("unavailable");
    expect(report.googleStatus).toBe(429);
    expect(lookupMissNote(ISBN, report)).toContain("Open Library had no record");
    expect(lookupMissNote(ISBN, report)).toContain("HTTP 429");
  });

  it("sends the store Google Books key when fetching free comps", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("key=store-saved-key");
      return new Response(JSON.stringify({
        items: [{ saleInfo: { listPrice: { amount: 16 } } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const comp = await fetchGoogleBooksComp(ISBN, "store-saved-key");
    expect(comp?.price_cents).toBe(1600);
  });
});
