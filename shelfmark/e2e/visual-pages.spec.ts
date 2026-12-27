// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const PAGES = [
  { path: "/", shot: "/opt/cursor/artifacts/front-door.png" },
  { path: "/s/the-printed-page-ingram", shot: "/opt/cursor/artifacts/tpp-storefront.png" },
  { path: "/s/the-printed-page-ingram/about", shot: "/opt/cursor/artifacts/tpp-about.png" },
] as const;

async function assertVisibleImagesLoaded(page: Page) {
  const images = page.locator("img");
  const count = await images.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const image = images.nth(index);
    if (!(await image.isVisible())) continue;
    await expect.poll(async () => image.evaluate((node) => {
      const img = node as HTMLImageElement;
      return img.complete && img.naturalWidth > 0;
    })).toBe(true);
  }
}

test("public bookstore pages return 200 and load every visible image", async ({ page, request }) => {
  await mkdir("/opt/cursor/artifacts", { recursive: true });
  for (const entry of PAGES) {
    const response = await request.get(entry.path);
    expect(response.status(), entry.path).toBe(200);
    await page.goto(entry.path, { waitUntil: "networkidle" });
    await assertVisibleImagesLoaded(page);
    await page.screenshot({ path: entry.shot, fullPage: true });
  }
});
