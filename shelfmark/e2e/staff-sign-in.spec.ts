// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const OWNER_PASSWORD = "printed-page-owner";
const OWNER_PASSWORD_NEXT = "printed-page-owner-2";
const CLERK_EMAIL = "clerk-e2e@example.com";
const CLERK_PASSWORD = "clerk-password-1";
const ARTIFACTS = process.env.M14_E2E_ARTIFACTS || "/opt/cursor/artifacts/m14-auth-e2e";

type Seed = { ownerEmail: string; ownerSetPasswordPath: string; store: string };

async function seed(): Promise<Seed> {
  return JSON.parse(await readFile(path.resolve("e2e/.seed.json"), "utf8")) as Seed;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Store settings" }).click();
  await expect(page.getByRole("heading", { name: "Staff sign-in" })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test("staff sign-in, invite link, and access controls", async ({ page, context, request }) => {
  const data = await seed();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await page.goto(data.ownerSetPasswordPath);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password").fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/01-owner-set-password.png`, fullPage: true });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await signIn(page, data.ownerEmail, "wrong-password-1");
  await expect(page.getByText("That email or password did not match.")).toBeVisible();

  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Account help")).toBeVisible();
  await page.getByLabel("Email").fill(data.ownerEmail);
  await page.getByRole("button", { name: "Ask for a reset" }).click();
  await expect(page.getByText("Ask your store owner or manager to reset your password.")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/02-forgot-password.png`, fullPage: true });
  await page.getByRole("button", { name: "Back to sign in" }).click();

  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();

  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await expect(staffCard.getByText("Email isn't set up yet. Copy this link and give it to them in person or by text.")).toBeVisible();

  await staffCard.getByLabel("Name").fill("Counter Clerk");
  await staffCard.getByLabel("Email").fill(CLERK_EMAIL);
  await staffCard.getByRole("button", { name: "Send invite" }).click();
  await expect(staffCard.getByText("Email isn't set up yet. Copy this link and give it to them in person or by text.")).toBeVisible();
  const inviteField = staffCard.getByLabel("One-time link");
  await expect(inviteField).toBeVisible();
  const inviteUrl = await inviteField.inputValue();
  expect(inviteUrl).toContain("/reset-password?token=");
  await staffCard.getByRole("button", { name: "Copy invite link" }).first().click();
  await expect(page.getByText(/It works once\./)).toBeVisible();
  await expect(staffCard.getByLabel("One-time link")).toHaveCount(0);
  await page.screenshot({ path: `${ARTIFACTS}/03-copy-invite-link.png`, fullPage: true });

  await staffCard.getByLabel("Current password").fill(OWNER_PASSWORD);
  await staffCard.getByLabel("New password").fill(OWNER_PASSWORD_NEXT);
  await staffCard.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. Use it the next time you sign in.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.ownerEmail, OWNER_PASSWORD_NEXT);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  await page.locator(".staff-management-card").getByLabel("New password").fill("should-not-save-1");
  await page.locator(".staff-management-card").getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Enter your current password to change it.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto(inviteUrl);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password").fill(CLERK_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.goto(inviteUrl);
  await page.getByLabel("New password").fill("clerk-password-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("That reset link is no longer valid. Ask for a new one.")).toBeVisible();

  await page.goto("/");
  await signIn(page, CLERK_EMAIL, CLERK_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Store settings" }).click();
  await expect(page.getByRole("heading", { name: "Staff sign-in" })).toHaveCount(0);
  const clerkStaff = await page.request.get(`/api/staff?store=${data.store}`);
  expect(clerkStaff.status()).toBe(403);
  await page.screenshot({ path: `${ARTIFACTS}/04-clerk-no-staff-management.png`, fullPage: true });

  const clerkCookies = await context.cookies();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, data.ownerEmail, OWNER_PASSWORD_NEXT);
  await openSettings(page);
  await page.getByRole("button", { name: "Turn off access" }).click();
  await expect(page.getByText("turned off")).toBeVisible();

  await page.locator(".mobile-hardware-card").getByLabel("Team member").selectOption("user:dev");
  await page.locator(".mobile-hardware-card").getByLabel("PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Save staff PIN" }).click();
  await expect(page.getByText("Staff PIN saved.")).toBeVisible();
  await page.getByRole("button", { name: "Switch clerk" }).click();
  await page.getByLabel("Staff PIN").fill("2468");
  await page.getByRole("button", { name: "Switch clerk" }).last().click();
  await expect(page.getByText(/clerk /)).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/05-pin-switch.png`, fullPage: true });

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, CLERK_EMAIL, CLERK_PASSWORD);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();

  const stale = await request.get(`/api/bootstrap?store=${data.store}`, {
    headers: { cookie: clerkCookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") },
  });
  expect(stale.status()).toBe(401);

  const bare = await request.get(`/api/bootstrap?store=${data.store}`);
  expect(bare.status()).toBe(401);
  const staffBare = await request.get(`/api/staff?store=${data.store}`);
  expect(staffBare.status()).toBe(401);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/06-signed-out.png`, fullPage: true });
});
