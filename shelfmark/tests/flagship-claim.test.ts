// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { canClaimFlagship, canIdentityClaimFlagship } from "../src/lib/flagship-owners";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

const previousOwnerEmails = process.env.FLAGSHIP_OWNER_EMAILS;

afterEach(async () => {
  if (previousOwnerEmails === undefined) delete process.env.FLAGSHIP_OWNER_EMAILS;
  else process.env.FLAGSHIP_OWNER_EMAILS = previousOwnerEmails;
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  if (!member) {
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", flagship.id, "Dev Viewer"],
    );
  }
});

function claimRequest() {
  return new Request("http://127.0.0.1:43123/api/onboarding", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
    body: JSON.stringify({ action: "claim-flagship" }),
  });
}

describe("flagship owner claim lock", () => {
  it("allows only the default owner emails and optional FLAGSHIP_OWNER_EMAILS, case-insensitively", () => {
    delete process.env.FLAGSHIP_OWNER_EMAILS;
    expect(canClaimFlagship("Aaron@RampartVigilancePublishing.com")).toBe(true);
    expect(canClaimFlagship("Kerri@RampartVigilancePublishing.com")).toBe(true);
    expect(canClaimFlagship("Aaron@CypressBound.com")).toBe(true);
    expect(canClaimFlagship("Kerri@CypressBound.com")).toBe(true);
    expect(canClaimFlagship("ThePrintedPageIngram@gmail.com")).toBe(true);
    expect(canClaimFlagship("Thursday7854@aol.com")).toBe(true);
    expect(canClaimFlagship("Aaron@RampartVigilance.com")).toBe(false);
    expect(canClaimFlagship("KERRIANNEPEACOCK@GMAIL.COM")).toBe(false);
    expect(canClaimFlagship("Info@ThePrintedPage-Ingram.com")).toBe(false);
    expect(canClaimFlagship("dev@example.com")).toBe(false);
    expect(canClaimFlagship("teammate@example.com")).toBe(false);
    expect(canClaimFlagship("")).toBe(false);
    expect(canClaimFlagship("dev@example.com", { NODE_ENV: "test", FLAGSHIP_OWNER_EMAILS: " Dev@Example.com, extra@example.com " })).toBe(true);
    expect(canClaimFlagship("extra@example.com", { NODE_ENV: "test", FLAGSHIP_OWNER_EMAILS: " Dev@Example.com, extra@example.com " })).toBe(true);
  });

  it("refuses an unlisted team admin and a private viewer whose email is not an owner email", () => {
    expect(canIdentityClaimFlagship({
      email: "aaron.cursor@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "dev@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "owner@example.com",
      kind: "person",
      appVisibility: "private",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "Thursday7854@aol.com",
      kind: "person",
      verified: true,
      emailVerified: true,
      appVisibility: "team",
      teamRole: "member",
    })).toBe(true);
    expect(canIdentityClaimFlagship({
      email: "ThePrintedPageIngram@gmail.com",
      kind: "person",
      verified: true,
      emailVerified: true,
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(true);
    expect(canIdentityClaimFlagship({
      email: "ThePrintedPageIngram@gmail.com",
      kind: "person",
      verified: true,
      emailVerified: false,
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "aaron@rampartvigilance.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "admin",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "dev@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "admin",
      verified: true,
      emailVerified: true,
    }, { NODE_ENV: "test", FLAGSHIP_OWNER_EMAILS: "dev@example.com" })).toBe(true);
  });

  it("rejects a team admin claim when the signed-in email is not an owner email", async () => {
    delete process.env.FLAGSHIP_OWNER_EMAILS;
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`delete from store_memberships where store_id = $1 or user_sub = $2`, [flagship!.id, "user:dev"]);
    const { GET, POST } = await import("../src/app/api/onboarding/route");
    const loaded = await GET(new Request("http://127.0.0.1:43123/api/onboarding"));
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({
      member: false,
      canClaimFlagship: false,
      viewerEmail: "dev@example.com",
    });
    const response = await POST(claimRequest());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "This account cannot claim the flagship store." });
    const membership = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      ["user:dev", flagship!.id],
    );
    expect(membership).toBeNull();
  });

  it("lets an allowlisted owner claim The Printed Page as the initial OWNER", async () => {
    process.env.FLAGSHIP_OWNER_EMAILS = "Dev@Example.com";
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`delete from store_memberships where store_id = $1 or user_sub = $2`, [flagship!.id, "user:dev"]);
    const { POST } = await import("../src/app/api/onboarding/route");
    const response = await POST(claimRequest());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, claimed: "flagship" });
    const membership = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      ["user:dev", flagship!.id],
    );
    expect(membership?.role).toBe("OWNER");
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
