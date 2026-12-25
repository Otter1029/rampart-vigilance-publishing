// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const OWNER_PASSWORD = "printed-page-owner";
const OWNER_PASSWORD_NEXT = "printed-page-owner-2";
const CLERK_EMAIL = "clerk-e2e@example.com";
const CLERK_PASSWORD = "clerk-password-1";
const ARTIFACTS = process.env.M14_E2E_ARTIFACTS || "/opt/cursor/artifacts/m14-auth-e2e";

type Seed = {
  ownerEmail: string;
  ownerSetPasswordPath: string;
  ownerUserSub: string;
  store: string;
  storeB: string;
  storeBOwnerEmail: string;
  storeBOwnerPassword: string;
  clerkAEmail: string;
  clerkAPassword: string;
  managerEmail: string;
  managerPassword: string;
  storeBManagerEmail: string;
  storeBManagerPassword: string;
  multiOwnerEmail: string;
  multiOwnerSub: string;
  viewerOwnerEmail: string;
  viewerOwnerSub: string;
};

let ownerPassword = OWNER_PASSWORD;
let clerkInviteUrl = "";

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

function csrfHeaders() {
  return {
    origin: "http://127.0.0.1:43124",
    "content-type": "application/json",
    "x-cypressbound-csrf": "cypressbound",
  };
}

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ request }) => {
  const reset = await request.post("/api/auth/e2e-reset-limits", {
    headers: csrfHeaders(),
    data: {},
  });
  expect(reset.status()).toBe(200);
});

test("owner sets the first password from the setup link", async ({ page, context }) => {
  const data = await seed();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(data.ownerSetPasswordPath);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password").fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/01-owner-set-password.png`, fullPage: true });
});

test("wrong password is rejected", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await signIn(page, data.ownerEmail, "wrong-password-1");
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
});

test("forgot password asks the owner or manager when mail is off", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Account help")).toBeVisible();
  await page.getByLabel("Email").fill(data.ownerEmail);
  await page.getByRole("button", { name: "Ask for a reset" }).click();
  await expect(page.getByText("Ask your store owner or manager to reset your password.")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/02-forgot-password.png`, fullPage: true });
});

test("sign out stays signed out after reload", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, data.ownerEmail, ownerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
});

test("owner invite copies a one-time clerk link and hides owner handoff", async ({ page, context }) => {
  const data = await seed();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await signIn(page, data.ownerEmail, ownerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await expect(staffCard.getByText("Email isn't set up yet. Copy this link and give it to them in person or by text.")).toBeVisible();
  await expect(staffCard.locator("li").filter({ hasText: "Owner" }).getByRole("button", { name: /Copy / })).toHaveCount(0);

  await staffCard.getByLabel("Name").fill("Counter Clerk");
  await staffCard.getByLabel("Email").fill(CLERK_EMAIL);
  await staffCard.getByRole("button", { name: "Send invite" }).click();
  const inviteField = staffCard.getByLabel("One-time link");
  await expect(inviteField).toBeVisible();
  clerkInviteUrl = await inviteField.inputValue();
  expect(clerkInviteUrl).toContain("/reset-password?token=");
  await staffCard.getByRole("button", { name: "Copy invite link" }).first().click();
  await expect(page.getByText(/It works once\./)).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/03-copy-invite-link.png`, fullPage: true });
});

test("owner changes a signed-in password with the current password", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, data.ownerEmail, ownerPassword);
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await staffCard.getByLabel("Current password").fill(ownerPassword);
  await staffCard.getByLabel("New password").fill(OWNER_PASSWORD_NEXT);
  await staffCard.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. Use it the next time you sign in.")).toBeVisible();
  ownerPassword = OWNER_PASSWORD_NEXT;

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.ownerEmail, ownerPassword);
  await openSettings(page);
  await page.locator(".staff-management-card").getByLabel("New password").fill("should-not-save-1");
  await page.locator(".staff-management-card").getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Enter your current password to change it.")).toBeVisible();
});

test("clerk sets a password and a reused invite link fails", async ({ page }) => {
  await page.goto(clerkInviteUrl);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password").fill(CLERK_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.goto(clerkInviteUrl);
  await page.getByLabel("New password").fill("clerk-password-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("That reset link is no longer valid. Ask for a new one.")).toBeVisible();
});

test("clerk cannot open staff management", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, CLERK_EMAIL, CLERK_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Store settings" }).click();
  await expect(page.getByRole("heading", { name: "Staff sign-in" })).toHaveCount(0);
  const clerkStaff = await page.request.get(`/api/staff?store=${data.store}`);
  expect(clerkStaff.status()).toBe(403);
  await page.screenshot({ path: `${ARTIFACTS}/04-clerk-no-staff-management.png`, fullPage: true });
});

test("owner can turn off a clerk, switch with a PIN, and a stale clerk session is rejected", async ({ page, context, request }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, CLERK_EMAIL, CLERK_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const clerkCookies = await context.cookies();
  await page.getByRole("button", { name: "Sign out" }).click();

  await signIn(page, data.ownerEmail, ownerPassword);
  await openSettings(page);
  await page.locator(".staff-management-card").locator("li").filter({ hasText: CLERK_EMAIL }).getByRole("button", { name: "Turn off access" }).click();
  await expect(page.getByText("turned off")).toBeVisible();

  await page.locator(".mobile-hardware-card").getByLabel("Team member").selectOption(data.ownerUserSub);
  await page.locator(".mobile-hardware-card").getByLabel("PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Save staff PIN" }).click();
  await expect(page.getByText("Staff PIN saved.")).toBeVisible();
  await page.getByRole("button", { name: "Switch clerk" }).click();
  await page.getByLabel("Staff PIN").fill("2468");
  await page.getByRole("button", { name: "Switch clerk" }).last().click();
  await expect(page.getByRole("banner")).toContainText("clerk ");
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
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/06-signed-out.png`, fullPage: true });
});

test("manager cannot hand off the owner", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, data.managerEmail, data.managerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await expect(staffCard.locator("li").filter({ hasText: "Owner" }).getByRole("button", { name: /Copy / })).toHaveCount(0);
  const attempt = await page.request.post(`/api/staff?store=${data.store}`, {
    headers: csrfHeaders(),
    data: { action: "handoff", user_sub: data.ownerUserSub },
  });
  expect(attempt.status()).toBe(403);
  const body = await attempt.json() as { path?: string; token?: string };
  expect(body.path).toBeUndefined();
  expect(body.token).toBeUndefined();
  await page.screenshot({ path: `${ARTIFACTS}/07-manager-owner-handoff-blocked.png`, fullPage: true });
});

function inviteBodyHasSecret(body: Record<string, unknown>): boolean {
  const text = JSON.stringify(body);
  return Boolean(body.path || body.token || body.link || body.url || /reset-password|token=/.test(text));
}

test("store B invite of an existing clerk or owner returns no link and the invitee accepts after signing in", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, data.storeBOwnerEmail, data.storeBOwnerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");

  await staffCard.getByLabel("Name").fill("Store A Clerk");
  await staffCard.getByLabel("Email").fill(data.clerkAEmail);
  await staffCard.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText("That person already has a CypressBound password. They can sign in and accept this store invite.")).toBeVisible();
  await expect(staffCard.getByLabel("One-time link")).toHaveCount(0);

  const clerkInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.clerkAEmail, display_name: "Store A Clerk", role: "CLERK" },
  });
  expect(clerkInvite.status()).toBe(200);
  const clerkBody = await clerkInvite.json() as Record<string, unknown>;
  expect(inviteBodyHasSecret(clerkBody)).toBe(false);

  const ownerInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.ownerEmail, display_name: "Store A Owner", role: "CLERK" },
  });
  expect(ownerInvite.status()).toBe(200);
  const ownerBody = await ownerInvite.json() as Record<string, unknown>;
  expect(inviteBodyHasSecret(ownerBody)).toBe(false);

  const clerkHandoff = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "handoff", user_sub: "staff:clerk-a-e2e" },
  });
  expect(clerkHandoff.status()).toBe(403);
  expect(inviteBodyHasSecret(await clerkHandoff.json() as Record<string, unknown>)).toBe(false);

  const ownerHandoff = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "handoff", user_sub: data.ownerUserSub },
  });
  expect(ownerHandoff.status()).toBe(403);
  expect(inviteBodyHasSecret(await ownerHandoff.json() as Record<string, unknown>)).toBe(false);

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, data.clerkAEmail, data.storeBOwnerPassword);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.ownerEmail, data.storeBOwnerPassword);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.clerkAEmail, data.clerkAPassword);
  await expect(page.getByRole("button", { name: "Accept invite" })).toBeVisible();
  await page.getByRole("button", { name: "Accept invite" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/08-cross-store-accept.png`, fullPage: true });

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, data.ownerEmail, ownerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept invite" })).toBeVisible();
});

test("store B manager cannot take over a multi-store owner or a viewer-only owner", async ({ page }) => {
  const data = await seed();
  await page.goto("/");
  await signIn(page, data.storeBManagerEmail, data.storeBManagerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await expect(staffCard.locator("li").filter({ hasText: data.multiOwnerEmail }).getByRole("button", { name: /Copy / })).toHaveCount(0);

  const handoff = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "handoff", user_sub: data.multiOwnerSub },
  });
  expect(handoff.status()).toBe(403);
  expect(inviteBodyHasSecret(await handoff.json() as Record<string, unknown>)).toBe(false);

  const viewerInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.viewerOwnerEmail, display_name: "Viewer Owner", role: "CLERK" },
  });
  expect(viewerInvite.status()).toBe(200);
  expect(inviteBodyHasSecret(await viewerInvite.json() as Record<string, unknown>)).toBe(false);

  const clerkInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.clerkAEmail, display_name: "Store A Clerk", role: "CLERK" },
  });
  expect(clerkInvite.status()).toBe(400);
  expect(inviteBodyHasSecret(await clerkInvite.json() as Record<string, unknown>)).toBe(false);

  const clerkHandoff = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "handoff", user_sub: "staff:clerk-a-e2e" },
  });
  expect(clerkHandoff.status()).toBe(403);
  expect(inviteBodyHasSecret(await clerkHandoff.json() as Record<string, unknown>)).toBe(false);
  await page.screenshot({ path: `${ARTIFACTS}/09-multistore-handoff-blocked.png`, fullPage: true });
});
