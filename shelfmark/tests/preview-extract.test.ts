// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { lookup } from "node:dns/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractBusinessMetadata, extractFromPublicWebsite } from "../src/lib/preview-extract";
import { PreviewExtractError, assertPublicDestination, isBlockedAddress, pinnedLookup, readPublicHttpUrl } from "../src/lib/preview-ssrf";

const httpsRequest = vi.hoisted(() => vi.fn());

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]),
}));

vi.mock("node:https", () => ({
  default: { request: httpsRequest },
  request: httpsRequest,
}));

const blocked = [
  "http://127.0.0.1/",
  "http://169.254.169.254/latest/meta-data/",
  "http://10.0.0.1/",
  "http://192.168.1.1/",
  "http://[::1]/",
  "http://localhost/",
  "file:///etc/passwd",
];

describe("preview website extract", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects private, loopback, metadata, and non-http addresses", async () => {
    const { POST } = await import("../src/app/api/public/preview-extract/route");
    for (const [index, url] of blocked.entries()) {
      const response = await POST(new Request("http://127.0.0.1:43123/api/public/preview-extract", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": `192.0.2.${90 + index}` },
        body: JSON.stringify({ url }),
      }));
      expect(response.status, url).toBe(400);
    }
  });

  it("accepts public bookstore domains and still rejects SSRF targets", () => {
    expect(readPublicHttpUrl("https://www.theprintedpage-ingram.com/").hostname).toBe("www.theprintedpage-ingram.com");
    expect(readPublicHttpUrl("https://example.com/").hostname).toBe("example.com");
    for (const url of blocked) {
      try {
        readPublicHttpUrl(url);
        throw new Error(`expected ${url} to be rejected`);
      } catch (error) {
        expect(error, url).toBeInstanceOf(PreviewExtractError);
        expect((error as PreviewExtractError).status, url).toBe(400);
      }
    }
  });

  it("blocks private address ranges and credentialed or odd-port URLs", () => {
    expect(isBlockedAddress("127.0.0.1")).toBe(true);
    expect(isBlockedAddress("169.254.169.254")).toBe(true);
    expect(isBlockedAddress("10.0.0.1")).toBe(true);
    expect(isBlockedAddress("192.168.1.1")).toBe(true);
    expect(isBlockedAddress("::1")).toBe(true);
    expect(isBlockedAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedAddress("8.8.8.8")).toBe(false);
    expect(() => readPublicHttpUrl("https://user:secret@example.com")).toThrow(/sign-in/);
    expect(() => readPublicHttpUrl("https://example.com:8443")).toThrow(/port/);
    expect(() => readPublicHttpUrl("file:///etc/passwd")).toThrow(/http/);
  });

  it("reads public bookstore details from page metadata", () => {
    const html = `
      <html><head>
        <title>Riverbend Books | Home</title>
        <meta property="og:site_name" content="Riverbend Books">
        <meta property="og:description" content="A quiet shop by the river.">
        <meta property="og:image" content="/photos/front.jpg">
        <meta name="theme-color" content="#173B2D">
        <link rel="apple-touch-icon" href="/apple.png">
        <script type="application/ld+json">${JSON.stringify({
          "@type": "BookStore",
          name: "Riverbend Books",
          logo: "https://cdn.example.com/logo.png",
          address: { streetAddress: "12 River Road", addressLocality: "Marlow", addressRegion: "OR" },
          openingHours: "Tue-Sat 10-6",
          sameAs: ["https://www.instagram.com/riverbendbooks"],
        })}</script>
      </head><body><a href="https://www.facebook.com/riverbendbooks">Facebook</a></body></html>
    `;
    const extracted = extractBusinessMetadata(html, "https://riverbend.example/");
    expect(extracted.store_name).toBe("Riverbend Books");
    expect(extracted.tagline).toBe("A quiet shop by the river.");
    expect(extracted.logo_url).toBe("https://cdn.example.com/logo.png");
    expect(extracted.hero_url).toBe("https://riverbend.example/photos/front.jpg");
    expect(extracted.theme_color).toBe("#173B2D");
    expect(extracted.city_state).toBe("Marlow, OR");
    expect(extracted.hours).toBe("Tue-Sat 10-6");
    expect(extracted.social_links).toEqual(expect.arrayContaining([
      "https://www.instagram.com/riverbendbooks",
      "https://www.facebook.com/riverbendbooks",
    ]));
  });

  it("returns a pinned address list when lookup is asked for every record", async () => {
    const pinned = pinnedLookup("8.8.8.8", 4);
    await new Promise<void>((resolve, reject) => {
      pinned("example.com", { all: true }, (error: NodeJS.ErrnoException | null, records: Array<{ address: string; family: number }>) => {
        try {
          expect(error).toBeNull();
          expect(records).toEqual([{ address: "8.8.8.8", family: 4 }]);
          resolve();
        } catch (caught) {
          reject(caught);
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      pinned("example.com", {}, (error: NodeJS.ErrnoException | null, address: string, family: number) => {
        try {
          expect(error).toBeNull();
          expect(address).toBe("8.8.8.8");
          expect(family).toBe(4);
          resolve();
        } catch (caught) {
          reject(caught);
        }
      });
    });
  });

  it("pins the verified public address and ignores a later DNS answer", async () => {
    const destination = await assertPublicDestination("https://example.com/");
    expect(destination.address).toBe("8.8.8.8");
    expect(destination.family).toBe(4);
    const pinned = pinnedLookup(destination.address, destination.family);
    await new Promise<void>((resolve, reject) => {
      pinned("rebind.example", {}, (error: NodeJS.ErrnoException | null, address: string, family: number) => {
        try {
          expect(error).toBeNull();
          expect(address).toBe("8.8.8.8");
          expect(family).toBe(4);
          resolve();
        } catch (caught) {
          reject(caught);
        }
      });
    });
  });

  it("rejects a hostname when any resolved address is private", async () => {
    vi.mocked(lookup).mockResolvedValueOnce([
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ] as never);
    await expect(assertPublicDestination("https://example.com/")).rejects.toBeInstanceOf(PreviewExtractError);
  });

  it("reads head metadata from an HTML page larger than the extract cap", async () => {
    const html = `<html><head>
      <title>Large Page Books</title>
      <meta property="og:site_name" content="Large Page Books">
      <meta property="og:description" content="A wide shop with a long page.">
      <meta property="og:image" content="https://cdn.example.com/hero.jpg">
      <meta name="theme-color" content="#173B2D">
    </head><body>${"x".repeat(512 * 1024)}</body></html>`;
    expect(html.length).toBeGreaterThan(512 * 1024);
    httpsRequest.mockImplementation((options: {
      hostname?: string;
      servername?: string;
      autoSelectFamily?: boolean;
      headers?: { Host?: string; "Accept-Encoding"?: string };
      lookup?: (hostname: string, options: unknown, callback: (error: null, address: string | Array<{ address: string; family: number }>, family?: number) => void) => void;
    }, callback: (response: Readable & { statusCode: number; headers: Record<string, string> }) => void) => {
      expect(options.hostname).toBe("example.com");
      expect(options.servername).toBe("example.com");
      expect(options.headers?.Host).toBe("example.com");
      expect(options.headers?.["Accept-Encoding"]).toBe("identity");
      expect(options.autoSelectFamily).toBe(false);
      options.lookup?.("example.com", { all: true }, (_error, records) => {
        expect(records).toEqual([{ address: "8.8.8.8", family: 4 }]);
      });
      const request = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
      request.destroy = () => undefined;
      request.end = () => {
        const response = Readable.from([Buffer.from(html)]) as Readable & { statusCode: number; headers: Record<string, string> };
        response.statusCode = 200;
        response.headers = { "content-type": "text/html; charset=utf-8" };
        callback(response);
      };
      return request;
    });
    const extracted = await extractFromPublicWebsite("https://example.com/");
    expect(extracted.store_name).toBe("Large Page Books");
    expect(extracted.tagline).toBe("A wide shop with a long page.");
    expect(extracted.hero_url).toBe("https://cdn.example.com/hero.jpg");
    expect(extracted.theme_color).toBe("#173B2D");
    expect(httpsRequest).toHaveBeenCalled();
  });
});
