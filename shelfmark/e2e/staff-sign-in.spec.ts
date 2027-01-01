// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const OWNER_PASSWORD = randomBytes(18).toString("base64url");
const OWNER_PASSWORD_NEXT = randomBytes(18).toString("base64url");
const CLERK_PASSWORD = randomBytes(18).toString("base64url");
const ARTIFACTS = process.env.M14_E2E_ARTIFACTS || "/opt/cursor/artifacts/m14-auth-e2e";

type Seed = {
  ownerEmail: string;
  ownerSetPasswordPath: string;
  ownerUserSub: string;
  setupEmail: string;
  setupPath: string;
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

async function seed(): Promise<Seed> {
  return JSON.parse(await readFile(path.resolve("e2e/.seed.json"), "utf8")) as Seed;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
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

async function openStaffSignIn(page: Page) {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Run the bookstore from one warm, simple place." })).toBeVisible();
}

async function ensureOwnerPassword(page: Page) {
  const data = await seed();
  await page.goto("/");
  const frontDoor = page.getByRole("heading", { name: "Run the bookstore from one warm, simple place." });
  const signedIn = page.getByRole("button", { name: "Sign out" });
  await expect(frontDoor.or(signedIn)).toBeVisible();
  if (await frontDoor.isVisible()) {
    await openStaffSignIn(page);
    await signIn(page, data.ownerEmail, OWNER_PASSWORD);
    const signInError = page.getByText("That email or password did not match.");
    await expect(signedIn.or(signInError)).toBeVisible();
    if (await signedIn.isVisible()) return;
    const token = new URL(data.ownerSetPasswordPath, "http://127.0.0.1:43124").searchParams.get("token") ?? "";
    const saved = await page.request.post("/api/auth/reset-password", {
      headers: csrfHeaders(),
      data: { token, password: OWNER_PASSWORD },
    });
    expect(saved.status()).toBe(200);
    await openStaffSignIn(page);
    await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  }
  await expect(signedIn).toBeVisible();
}

async function inviteClerk(page: Page, store: string, email: string, name: string) {
  const invited = await page.request.post(`/api/staff?store=${store}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email, display_name: name, role: "CLERK" },
  });
  expect(invited.status(), await invited.text()).toBe(200);
  return invited.json() as Promise<{ path?: string }>;
}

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
  await page.goto(data.setupPath);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/01-owner-set-password.png`, fullPage: true });
});

test("signed-out visitors see the public front door and store APIs stay closed", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Run the bookstore from one warm, simple place." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "$49 a month or $499 a year" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Staff sign in" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "See live bookstore example" })).toHaveAttribute("href", "/s/the-printed-page-ingram/about");
  await expect(page.getByText("610 Highway 39")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  const bootstrap = await request.get("/api/bootstrap");
  expect(bootstrap.status()).toBe(401);
  await page.getByRole("link", { name: "Staff sign in" }).first().click();
  await expect(page.getByRole("heading", { name: "Sign in to CypressBound" })).toBeVisible();
});

test("wrong password is rejected", async ({ page }) => {
  const data = await seed();
  await ensureOwnerPassword(page);
  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, data.ownerEmail, "wrong-password-1");
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
});

test("forgot password asks the owner or manager when mail is off", async ({ page }) => {
  const data = await seed();
  await openStaffSignIn(page);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByText("Account help")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(data.ownerEmail);
  await page.getByRole("button", { name: "Ask for a reset" }).click();
  await expect(page.getByRole("status")).toHaveText("Ask your store owner or manager to reset your password.");
  await page.screenshot({ path: `${ARTIFACTS}/02-forgot-password.png`, fullPage: true });
});

test("sign out stays signed out after reload", async ({ page }) => {
  await ensureOwnerPassword(page);
  await signOut(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Run the bookstore from one warm, simple place." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
});

test("owner invite copies a one-time clerk link and hides owner handoff", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await ensureOwnerPassword(page);
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await expect(staffCard.getByText("Email isn't set up yet. Copy this link and give it to them in person or by text.")).toBeVisible();
  await expect(staffCard.locator("li").filter({ hasText: "Owner" }).getByRole("button", { name: /Copy / })).toHaveCount(0);

  await staffCard.getByLabel("Name", { exact: true }).fill("Counter Clerk");
  await staffCard.getByLabel("Email", { exact: true }).fill("clerk-copy-e2e@example.com");
  await staffCard.getByRole("button", { name: "Send invite" }).click();
  const inviteField = staffCard.getByLabel("One-time link", { exact: true });
  await expect(inviteField).toBeVisible();
  const clerkInviteUrl = await inviteField.inputValue();
  expect(clerkInviteUrl).toContain("/reset-password?token=");
  await staffCard.getByRole("button", { name: "Copy invite link" }).first().click();
  await expect(page.getByText(/It works once\./)).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/03-copy-invite-link.png`, fullPage: true });
});

test("owner changes a signed-in password with the current password", async ({ page }) => {
  const data = await seed();
  await ensureOwnerPassword(page);
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");
  await staffCard.getByLabel("Current password", { exact: true }).fill(OWNER_PASSWORD);
  await staffCard.getByLabel("New password", { exact: true }).fill(OWNER_PASSWORD_NEXT);
  await staffCard.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. Use it the next time you sign in.")).toBeVisible();

  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.ownerEmail, OWNER_PASSWORD_NEXT);
  await openSettings(page);
  await page.locator(".staff-management-card").getByLabel("New password", { exact: true }).fill("should-not-save-1");
  await page.locator(".staff-management-card").getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Enter your current password to change it.")).toBeVisible();

  await page.locator(".staff-management-card").getByLabel("Current password", { exact: true }).fill(OWNER_PASSWORD_NEXT);
  await page.locator(".staff-management-card").getByLabel("New password", { exact: true }).fill(OWNER_PASSWORD);
  await page.locator(".staff-management-card").getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. Use it the next time you sign in.")).toBeVisible();
});

test("clerk sets a password and a reused invite link fails", async ({ page }) => {
  const data = await seed();
  await ensureOwnerPassword(page);
  const invited = await inviteClerk(page, data.store, "clerk-reuse-e2e@example.com", "Reuse Clerk");
  const clerkInviteUrl = invited.path ?? "";
  expect(clerkInviteUrl).toContain("/reset-password?token=");
  await page.goto(clerkInviteUrl);
  await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(CLERK_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved. You can sign in now.")).toBeVisible();
  await page.goto(clerkInviteUrl);
  await page.getByLabel("New password", { exact: true }).fill("clerk-password-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("That reset link is no longer valid. Ask for a new one.")).toBeVisible();
});

test("clerk cannot open staff management", async ({ page }) => {
  const data = await seed();
  await ensureOwnerPassword(page);
  const invited = await inviteClerk(page, data.store, "clerk-scope-e2e@example.com", "Scope Clerk");
  const token = new URL(invited.path ?? "", "http://127.0.0.1:43124").searchParams.get("token") ?? "";
  const saved = await page.request.post("/api/auth/reset-password", {
    headers: csrfHeaders(),
    data: { token, password: CLERK_PASSWORD },
  });
  expect(saved.status()).toBe(200);
  await page.goto("/");
  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, "clerk-scope-e2e@example.com", CLERK_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Store settings" }).click();
  await expect(page.getByRole("heading", { name: "Staff sign-in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send invite" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Employee records" })).toHaveCount(0);
  const clerkStaff = await page.request.get(`/api/staff?store=${data.store}`);
  expect(clerkStaff.status()).toBe(200);
  const clerkRecords = await page.request.get(`/api/v1/staff/employee-records?store=${data.store}`);
  expect(clerkRecords.status()).toBe(403);
  await page.screenshot({ path: `${ARTIFACTS}/04-clerk-no-staff-management.png`, fullPage: true });
});

test("owner can turn off a clerk, switch with a PIN, and a stale clerk session is rejected", async ({ page, context, request }) => {
  const data = await seed();
  await ensureOwnerPassword(page);
  const email = "clerk-pin-e2e@example.com";
  const invited = await inviteClerk(page, data.store, email, "PIN Clerk");
  const token = new URL(invited.path ?? "", "http://127.0.0.1:43124").searchParams.get("token") ?? "";
  expect((await page.request.post("/api/auth/reset-password", {
    headers: csrfHeaders(),
    data: { token, password: CLERK_PASSWORD },
  })).status()).toBe(200);

  await page.goto("/");
  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, email, CLERK_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const clerkCookies = await context.cookies();
  await signOut(page);
  await openStaffSignIn(page);

  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await openSettings(page);
  await page.locator(".staff-management-card").locator("li").filter({ hasText: email }).getByRole("button", { name: "Turn off access" }).click();
  await expect(page.getByText("turned off")).toBeVisible();

  await page.locator(".mobile-hardware-card").getByRole("combobox", { name: "Team member", exact: true }).selectOption(data.ownerUserSub);
  await page.locator(".mobile-hardware-card").getByLabel("PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Save staff PIN" }).click();
  await expect(page.getByText("Staff PIN saved.")).toBeVisible();
  await page.getByRole("button", { name: "Switch clerk" }).click();
  await page.getByLabel("Staff PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Switch clerk" }).last().click();
  await expect(page.getByRole("banner")).toContainText("clerk ");
  await page.screenshot({ path: `${ARTIFACTS}/05-pin-switch.png`, fullPage: true });

  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, email, CLERK_PASSWORD);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();

  const stale = await request.get(`/api/bootstrap?store=${data.store}`, {
    headers: { cookie: clerkCookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") },
  });
  expect(stale.status()).toBe(401);
  const bare = await request.get(`/api/bootstrap?store=${data.store}`);
  expect(bare.status()).toBe(401);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Run the bookstore from one warm, simple place." })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/06-signed-out.png`, fullPage: true });
});

test("manager cannot hand off the owner", async ({ page }) => {
  const data = await seed();
  await openStaffSignIn(page);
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
  await openStaffSignIn(page);
  await signIn(page, data.storeBOwnerEmail, data.storeBOwnerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openSettings(page);
  const staffCard = page.locator(".staff-management-card");

  await staffCard.getByLabel("Name", { exact: true }).fill("Store A Clerk");
  await staffCard.getByLabel("Email", { exact: true }).fill(data.clerkAEmail);
  await staffCard.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText("That person already has a CypressBound password. They can sign in and accept this store invite.")).toBeVisible();
  await expect(staffCard.getByLabel("One-time link", { exact: true })).toHaveCount(0);

  const clerkInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.clerkAEmail, display_name: "Store A Clerk", role: "CLERK" },
  });
  expect([200, 400]).toContain(clerkInvite.status());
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

  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, data.clerkAEmail, data.storeBOwnerPassword);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await ensureOwnerPassword(page);
  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, data.ownerEmail, data.storeBOwnerPassword);
  await expect(page.getByText("That email or password did not match.")).toBeVisible();
  await signIn(page, data.clerkAEmail, data.clerkAPassword);
  await expect(page.getByRole("button", { name: "Accept invite" })).toBeVisible();
  await page.getByRole("button", { name: "Accept invite" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.screenshot({ path: `${ARTIFACTS}/08-cross-store-accept.png`, fullPage: true });

  await signOut(page);
  await openStaffSignIn(page);
  await signIn(page, data.ownerEmail, OWNER_PASSWORD);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept invite" })).toBeVisible();
});

test("store B manager cannot take over a multi-store owner or a viewer-only owner", async ({ page }) => {
  const data = await seed();
  await openStaffSignIn(page);
  await signIn(page, data.storeBOwnerEmail, data.storeBOwnerPassword);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const firstInvite = await page.request.post(`/api/staff?store=${data.storeB}`, {
    headers: csrfHeaders(),
    data: { action: "invite", email: data.clerkAEmail, display_name: "Store A Clerk", role: "CLERK" },
  });
  expect([200, 400]).toContain(firstInvite.status());
  expect(inviteBodyHasSecret(await firstInvite.json() as Record<string, unknown>)).toBe(false);
  await signOut(page);
  await openStaffSignIn(page);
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
