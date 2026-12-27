// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("interested bookstore can sign up from the front door", async ({ page }) => {
  await mkdir("/opt/cursor/artifacts", { recursive: true });
  await page.goto("/");
  await page.getByRole("link", { name: "Request bookstore access" }).first().click();
  await expect(page).toHaveURL(/\/get-started$/);
  await expect(page.getByRole("heading", { name: "Tell us about your bookstore." })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/get-started.png", fullPage: true });

  await page.getByLabel("Store name").fill("[TEST] Hill Country Books");
  await page.getByLabel("Owner / contact name").fill("Alex Reader");
  await page.getByLabel("Email", { exact: true }).fill("alex@example.com");
  await page.getByLabel("Phone").fill("8305550100");
  await page.getByLabel("City / State").fill("Kerrville, TX");
  await page.getByLabel("Website / Socials").fill("https://example.com");
  await page.getByLabel("Current POS / Inventory System").fill("Square and spreadsheets");
  await page.getByLabel("Approx. title count").selectOption("Under 2,500");
  await page.getByLabel("$499 a year").check();
  await page.getByLabel("Notes").fill("Please follow up after the pilot.");
  await page.getByRole("button", { name: "Send bookstore sign-up" }).click();

  await expect(page.getByRole("heading", { name: "Thank you. We have your bookstore note." })).toBeVisible();
  await expect(page.getByText(/CB-SIGNUP-/)).toBeVisible();
});
