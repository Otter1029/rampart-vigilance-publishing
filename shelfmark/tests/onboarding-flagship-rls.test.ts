// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { requireSession } from "../src/lib/auth";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

async function resetRole() {
  await sql(`reset role`).catch(() => undefined);
}

async function asAppRole<T>(fn: () => Promise<T>): Promise<T> {
  await sql(`set role cypressbound_app`);
  try {
    const role = await sqlOne<{ current_user: string }>(`select current_user`);
    expect(role?.current_user).toBe("cypressbound_app");
    return await fn();
  } finally {
    await resetRole();
  }
}

async function flagshipId(): Promise<string> {
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  expect(flagship?.id).toBeTruthy();
  return flagship!.id;
}

const previousOwnerEmails = process.env.FLAGSHIP_OWNER_EMAILS;

async function restoreDevOwner() {
  await resetRole();
  clearTenantContext();
  if (previousOwnerEmails === undefined) delete process.env.FLAGSHIP_OWNER_EMAILS;
  else process.env.FLAGSHIP_OWNER_EMAILS = previousOwnerEmails;
  await ensureStoreReady();
  const id = await flagshipId();
  await sql(`delete from store_memberships where user_sub in ('user:dev', 'user:second-claimant')`);
  const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", id]);
  if (!member) {
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", id, "Dev Viewer"],
    );
  }
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("onboarding under cypressbound_app FORCE RLS", () => {
  it("reports an open flagship, claims it, rejects a second claimant, and creates a store", async () => {
    await ensureStoreReady();
    const forced = await sqlOne<{ forced: boolean }>(
      `select relforcerowsecurity as forced from pg_class where relname = 'stores'`,
    );
    expect(forced?.forced).toBe(true);

    process.env.FLAGSHIP_OWNER_EMAILS = "dev@example.com";
    const id = await flagshipId();
    await sql(`delete from store_memberships where store_id = $1 or user_sub = $2`, [id, "user:dev"]);

    const { GET, POST } = await import("../src/app/api/onboarding/route");

    await asAppRole(async () => {
      const hidden = await sql<{ id: string }>(`select id from stores where is_flagship = true`);
      expect(hidden).toHaveLength(0);

      const loaded = await GET(new Request("http://127.0.0.1:43123/api/onboarding"));
      expect(loaded.status).toBe(200);
      expect(await loaded.json()).toMatchObject({ member: false, flagshipOpen: true });

      const session = await requireSession(new Request("http://127.0.0.1:43123/api/onboarding"));
      expect(session).toBeInstanceOf(Response);
      expect((session as Response).status).toBe(403);
      expect(await (session as Response).json()).toMatchObject({ onboarding: true, flagshipOpen: true });

      const claimed = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ action: "claim-flagship" }),
      }));
      expect(claimed.status).toBe(200);
      expect(claimed.status).not.toBe(500);
      expect(await claimed.json()).toEqual({ ok: true, claimed: "flagship" });
    });

    const membership = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      ["user:dev", id],
    );
    expect(membership?.role).toBe("OWNER");

    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:second-claimant", id, "Second Claimant"],
    );

    await asAppRole(async () => {
      const second = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ action: "claim-flagship" }),
      }));
      expect(second.status).toBe(403);
      expect(await second.json()).toMatchObject({
        error: "The flagship store already has an owner. Ask that owner to add you.",
      });
    });

    await sql(`delete from store_memberships where user_sub in ('user:dev', 'user:second-claimant')`);

    await asAppRole(async () => {
      const created = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({
          display_name: "RLS Force Books",
          address: "12 Main Street, Kerrville, TX 78028",
        }),
      }));
      const createdBody = await created.json() as { ok?: boolean; error?: string; store?: { slug?: string } };
      expect(created.status, createdBody.error ?? JSON.stringify(createdBody)).toBe(200);
      expect(createdBody.ok).toBe(true);
      expect(createdBody.store?.slug).toBe("rls-force-books");
    });
  });
});
