// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_STORES } from "../src/lib/demo-storefronts";

const ROOT = path.resolve(__dirname, "..");

describe("notional demos and preview", () => {
  it("keeps the three fictional demo stores on static data", async () => {
    expect(DEMO_STORES.map((store) => store.name)).toEqual([
      "Kestrelbend Bookshop",
      "Marlowpine Folio & Exchange",
      "Briarhollow Literary Commons",
    ]);
    expect(DEMO_STORES[0]?.location).toBe("412 Maple Street, Pebble Creek, OR 97485");
    expect(DEMO_STORES.map((store) => store.location).join(" ")).not.toContain("97499");
    const files = [
      "src/app/demos/page.tsx",
      "src/app/demos/[slug]/page.tsx",
      "src/components/DemoStorefront.tsx",
      "src/lib/demo-storefronts.ts",
    ];
    for (const file of files) {
      const text = await readFile(path.join(ROOT, file), "utf8");
      expect(text).not.toMatch(/from "@\/lib\/db"|from "@\/lib\/seed"/);
    }
  });

  it("keeps the preview builder and branding request copy", async () => {
    const preview = await readFile(path.join(ROOT, "src/components/PreviewBuilder.tsx"), "utf8");
    const started = await readFile(path.join(ROOT, "src/components/GetStartedForm.tsx"), "utf8");
    expect(preview).toContain("Paste a bookstore&apos;s public website URL");
    expect(preview).toContain("Auto-fill from website");
    expect(preview).toContain("Bookstore Branding &amp; Design Services");
    expect(preview).toContain("Include RVP Branding &amp; Storefront Design Services in my request");
    expect(preview).toContain("csrfFetch");
    expect(preview).toContain("preview-store-logo object-contain");
    expect(preview).toContain("socialLabel(href)");
    expect(preview).not.toContain('href.replace(/^https:\\/\\//, "")');
    expect(started).toContain("Interested in RVP Branding &amp; Storefront Design Services");
    expect(started).toContain("fulfilled by Rampart Vigilance Publishing LLC");
  });

  it("ships the branded social preview image and a native refunds page", async () => {
    const layout = await readFile(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    const refunds = await readFile(path.join(ROOT, "src/app/refunds/page.tsx"), "utf8");
    expect(layout).toContain('images: ["/images/cypressbound-hero-banner.jpg"]');
    expect(refunds).toContain("LegalPage");
    expect(refunds).toContain("3.1 Free trial");
    expect(refunds).not.toContain("redirect(");
  });
});
