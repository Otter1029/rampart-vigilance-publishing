// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";
import { showTurnOffAccess, staffDisplayName } from "../src/lib/staff-display";

const STORE = "the-printed-page-ingram";
const ROOT = path.resolve(__dirname, "..");

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function restoreDevOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
  await ensureOwnerStaffAccount();
  await sql(
    `update staff_accounts set display_name = 'Dev Viewer', updated_at = now() where email = $1`,
    [OWNER_LOGIN_EMAIL],
  );
  await sql(
    `update store_memberships set display_name = 'Dev Viewer', updated_at = now() where user_sub = $1 and store_id = $2`,
    ["user:dev", flagship.id],
  );
}

afterEach(async () => {
  delete process.env.CURSOR_APP_ID;
  await resetPersistedRateLimits();
  await restoreDevOwner();
  await ensureOwnerStaffAccount();
});

describe("milestone 14 staff display polish", () => {
  it("never shows the Grok Bot dev placeholder name on the staff list", async () => {
    await restoreDevOwner();
    expect(staffDisplayName("Dev Viewer", OWNER_LOGIN_EMAIL)).toBe(OWNER_LOGIN_EMAIL);
    expect(staffDisplayName("Printed Page Owner", OWNER_LOGIN_EMAIL)).toBe("Printed Page Owner");
    expect(staffDisplayName("", OWNER_LOGIN_EMAIL)).toBe(OWNER_LOGIN_EMAIL);

    const owner = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    await sql(`update staff_accounts set password_hash = $2, password_set_at = now() where id = $1`, [
      owner!.id,
      await hashPassword("printed-page-owner"),
    ]);
    const { POST: signIn } = await import("../src/app/api/auth/sign-in/route");
    const signed = await signIn(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
    }));
    expect(signed.status).toBe(200);
    const cookie = (signed.headers.getSetCookie?.() ?? []).find((value) => value.startsWith("cypressbound_staff="))?.split(";")[0] ?? "";
    process.env.CURSOR_APP_ID = "test-app";

    const { GET } = await import("../src/app/api/staff/route");
    const listed = await GET(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    expect(listed.status, await listed.clone().text()).toBe(200);
    const body = await listed.json() as { members: Array<{ user_sub: string; display_name: string; role: string; email: string | null; status: string; signed_in: boolean }> };
    const ownerRow = body.members.find((member) => member.role === "OWNER");
    expect(ownerRow?.display_name).not.toBe("Dev Viewer");
    expect(ownerRow?.display_name).toBe(OWNER_LOGIN_EMAIL);
    expect(showTurnOffAccess(ownerRow!, ownerRow!.user_sub)).toBe(false);

    await sql(`update staff_accounts set display_name = 'Printed Page Owner' where email = $1`, [OWNER_LOGIN_EMAIL]);
    const named = await GET(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    const namedBody = await named.json() as { members: Array<{ display_name: string; role: string }> };
    expect(namedBody.members.find((member) => member.role === "OWNER")?.display_name).toBe("Printed Page Owner");

    const { POST: staff } = await import("../src/app/api/staff/route");
    const invited = await staff(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({ action: "invite", email: "clerk-polish@example.com", display_name: "Counter Clerk", role: "CLERK" }),
    }));
    expect(invited.status, await invited.clone().text()).toBe(200);
    const afterInvite = await GET(new Request(`http://127.0.0.1:43123/api/staff?store=${STORE}`, {
      headers: headers({ cookie }),
    }));
    const afterBody = await afterInvite.json() as { members: Array<{ user_sub: string; display_name: string; role: string; email: string | null; status: string; signed_in: boolean }> };
    const clerkRow = afterBody.members.find((member) => member.email === "clerk-polish@example.com");
    expect(clerkRow?.display_name).toBe("Counter Clerk");
    expect(showTurnOffAccess(clerkRow!, ownerRow!.user_sub)).toBe(true);
    expect(afterBody.members.some((member) => member.display_name === "Dev Viewer")).toBe(false);
  });

  it("keeps the Next.js developer indicator off and starts the production server", async () => {
    const config = await readFile(path.join(ROOT, "next.config.ts"), "utf8");
    const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")) as { scripts: { start: string; lint: string } };
    expect(config).toMatch(/devIndicators:\s*false/);
    expect(pkg.scripts.start).toMatch(/\bnext start\b/);
    expect(pkg.scripts.start).not.toMatch(/\bnext dev\b/);
    expect(pkg.scripts.lint).toContain("check-dev-indicators.mjs");
    const layout = await readFile(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("Newsreader");
    expect(layout).toContain("next/font/google");
    const gate = await readFile(path.join(ROOT, "src/components/SignInGate.tsx"), "utf8");
    expect(gate).toContain("Account help");
    const socials = await readFile(path.join(ROOT, "src/components/m5/WebsiteSocialsCard.tsx"), "utf8");
    expect(socials).toContain("Links must start with https://.");
    expect(socials).not.toContain("javascript:, data:, and http:// are rejected");
  });
});
