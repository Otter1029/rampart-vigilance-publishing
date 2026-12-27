// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { storeVisualBranding } from "../src/lib/store-branding";

const ROOT = path.resolve(__dirname, "..");

describe("visual branding", () => {
  it("ships the verified bookstore images and the CypressBound mark", async () => {
    for (const file of [
      "public/images/cypressbound-hero-banner.jpg",
      "public/images/tpp-storefront-banner.jpg",
      "public/images/tpp-flagship-card.jpg",
      "public/images/tpp-logo-white.png",
      "public/images/tpp-logo-green.png",
      "public/images/cypressbound-logo.svg",
      "public/images/demo-kestrelbend-banner.jpg",
      "public/images/demo-marlowpine-banner.jpg",
      "public/images/demo-briarhollow-banner.jpg",
    ]) {
      await access(path.join(ROOT, file));
    }
    const mark = await readFile(path.join(ROOT, "public/images/cypressbound-logo.svg"), "utf8");
    expect(mark).toContain("#173B2D");
    expect(mark).toContain("#C59B27");
    expect(mark).toContain("#F6F2E8");
  });

  it("returns flagship bookstore art and a calm fallback for any other store", () => {
    expect(storeVisualBranding("the-printed-page-ingram")).toEqual({
      logoLightUrl: "/images/tpp-logo-white.png",
      logoDarkUrl: "/images/tpp-logo-green.png",
      heroBannerUrl: "/images/tpp-storefront-banner.jpg",
      tagline: "Where Stories Reside",
      monogram: false,
    });
    expect(storeVisualBranding("other-bookstore")).toMatchObject({
      heroBannerUrl: "/images/cypressbound-hero-banner.jpg",
      logoLightUrl: "/images/cypressbound-logo.svg",
      monogram: true,
    });
  });

  it("keeps the front door hero, flagship card, and locked founder copy", async () => {
    const door = await readFile(path.join(ROOT, "src/components/PublicFrontDoor.tsx"), "utf8");
    expect(door).toContain("/images/cypressbound-hero-banner.jpg");
    expect(door).toContain("/images/tpp-flagship-card.jpg");
    expect(door).not.toContain("/images/tpp-storefront-banner.jpg");
    expect(door).toContain("/images/tpp-logo-white.png");
    expect(door).toContain("Live Flagship Bookstore");
    expect(door).toContain("The Printed Page — Ingram, TX");
    expect(door).toContain('href="/s/the-printed-page-ingram"');
    expect(door).toContain("$49 a month or $499 a year");
    expect(door).toContain("See live bookstore example");
    expect(door).not.toMatch(/610 Highway 39/);
  });
});
