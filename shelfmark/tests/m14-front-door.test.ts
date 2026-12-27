// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

describe("public front door", () => {
  it("keeps founder pricing and staff sign-in on the public page without store data", async () => {
    const door = await readFile(path.join(ROOT, "src/components/PublicFrontDoor.tsx"), "utf8");
    const home = await readFile(path.join(ROOT, "src/app/page.tsx"), "utf8");
    const billing = await readFile(path.join(ROOT, "src/components/m9/PlanBillingScreen.tsx"), "utf8");
    const gate = await readFile(path.join(ROOT, "src/components/SignInGate.tsx"), "utf8");
    const reset = await readFile(path.join(ROOT, "src/app/reset-password/page.tsx"), "utf8");

    expect(door).toContain("$49 a month or $499 a year");
    expect(door).toContain("Staff sign in");
    expect(door).toContain("Open your bookstore account");
    expect(door).toContain('href="/signup"');
    expect(door).toContain('href="/sign-in"');
    expect(door).toContain("See live bookstore example");
    expect(door).toContain('href="/get-started"');
    expect(door).toContain("Request bookstore access");
    expect(door).toContain('href="/s/the-printed-page-ingram/about"');
    expect(door).toContain("Inventory and barcode scanning");
    expect(door).toContain("Used-book trade-ins");
    expect(door).toContain("Square and Clover counter checkout");
    expect(door).toContain("Ingram wholesale and box receiving");
    expect(door).toContain("Special orders");
    expect(door).toContain("Customer newsletters");
    expect(door).toContain("early access");
    expect(door).not.toMatch(/610 Highway 39|aaron@rampartvigilance\.com/i);
    expect(home).toContain("PublicFrontDoor");
    expect(home).toContain("CypressboundApp");
    expect(billing).toContain("$49 a month or $499 a year");
    expect(gate).not.toContain("610 Highway 39");
    expect(gate).toContain("Independent bookstore operations");
    expect(gate).not.toContain("The Printed Page");
    expect(reset).toContain("Independent bookstore operations");
    expect(reset).not.toContain("The Printed Page");
    expect(reset).not.toContain("610 Highway 39");
  });

  it("still rejects store APIs when nobody is signed in", async () => {
    const { ensureStoreReady } = await import("../src/lib/seed");
    await ensureStoreReady();
    process.env.CURSOR_APP_ID = "test-app";
    try {
      const { GET } = await import("../src/app/api/bootstrap/route");
      const response = await GET(new Request("http://127.0.0.1:43123/api/bootstrap"));
      expect(response.status).toBe(401);
    } finally {
      delete process.env.CURSOR_APP_ID;
    }
  });
});
