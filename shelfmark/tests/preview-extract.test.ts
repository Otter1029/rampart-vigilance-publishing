// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import { extractBusinessMetadata } from "../src/lib/preview-extract";
import { PreviewExtractError, isBlockedAddress, readPublicHttpUrl } from "../src/lib/preview-ssrf";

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
});
