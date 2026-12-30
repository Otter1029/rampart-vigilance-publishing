// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("notional demos and the storefront preview stay usable", async ({ page }) => {
  await mkdir("/opt/cursor/artifacts", { recursive: true });

  const demos = await page.goto("/demos");
  expect(demos?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Three fictional bookstores, side by side." })).toBeVisible();
  await expect(page.getByText("Notional CypressBound Demos").first()).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/demos-index.png", fullPage: true });

  for (const store of [
    { path: "/demos/kestrelbend-bookshop", ribbon: "Notional CypressBound Demo · Standard (Normal) Tier" },
    { path: "/demos/marlowpine-folio", ribbon: "Notional CypressBound Demo · Premium (Pro) Tier" },
    { path: "/demos/briarhollow-commons", ribbon: "Notional CypressBound Demo · Flagship (Community) Tier" },
  ]) {
    const response = await page.goto(store.path);
    expect(response?.status()).toBe(200);
    await expect(page.getByText(store.ribbon)).toBeVisible();
    await expect(page.getByRole("link", { name: "Preview your store" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Request bookstore access" })).toBeVisible();
    const banner = page.locator(".demo-hero img");
    await expect(banner).toBeVisible();
    expect(await banner.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await page.screenshot({ path: "/opt/cursor/artifacts/demo-briarhollow.png", fullPage: true });

  const preview = await page.goto("/preview");
  expect(preview?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Paste a bookstore's public website URL" })).toBeVisible();
  await page.getByLabel("Bookstore name").fill("Hill Country Books");
  await page.getByLabel("City / State").fill("Kerrville, TX");
  await page.getByLabel("Tagline").fill("A quiet shop on the square.");
  await expect(page.getByRole("heading", { name: "Hill Country Books" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Standard (Normal)" }).click();
  await expect(page.getByText("Standard (Normal)").first()).toBeVisible();
  await page.getByRole("button", { name: "Upgraded (Premium)" }).click();
  await expect(page.getByRole("heading", { name: "Bookstore Branding & Design Services" })).toBeVisible();
  await page.getByRole("button", { name: "Side-by-Side" }).click();
  await page.getByLabel("Include RVP Branding & Storefront Design Services in my request").check();
  await page.screenshot({ path: "/opt/cursor/artifacts/preview-builder.png", fullPage: true });

  await page.route("**/api/public/preview-extract", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        store_name: "Riverbend Books",
        tagline: "A quiet shop by the river.",
        city_state: "Marlow, OR",
        logo_url: "https://invalid.example/missing-logo.png",
        hero_url: "https://invalid.example/missing-hero.jpg",
        theme_color: "#173B2D",
        hours: "Tue-Sat 10-6",
        social_links: ["https://www.instagram.com/riverbendbooks"],
        website: "https://riverbend.example/",
      }),
    });
  });
  await page.getByLabel("Website address").fill("https://riverbend.example/");
  await page.getByRole("button", { name: "Auto-fill from website" }).click();
  await expect(page.getByRole("heading", { name: "Riverbend Books" }).first()).toBeVisible();
  await expect(page.locator(".preview-store .demo-crest").first()).toBeVisible();

  await page.unroute("**/api/public/preview-extract");
  await page.getByLabel("Website address").fill("http://127.0.0.1");
  await page.getByRole("button", { name: "Auto-fill from website" }).click();
  await expect(page.getByText("That website address is not a public site.")).toBeVisible();
  await expect(page.getByLabel("Bookstore name")).toHaveValue("Riverbend Books");

  await page.getByRole("link", { name: "Launch this storefront" }).click();
  await expect(page).toHaveURL(/\/get-started\?/);
  await expect(page.getByLabel("Store name")).toHaveValue("Riverbend Books");
  await expect(page.getByLabel("City / State")).toHaveValue("Marlow, OR");
  await expect(page.getByLabel("Interested in RVP Branding & Storefront Design Services")).toBeChecked();
});
