// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { mutationGuard, requireSameOrigin } from "../src/lib/request-guard";
import { canClaimFlagship, canIdentityClaimFlagship } from "../src/lib/flagship-owners";
import { storeWebAddressFromName } from "../src/lib/store-web-address";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

const previous = {
  TRUST_PROXY: process.env.TRUST_PROXY,
  CYPRESSBOUND_TRUST_PROXY: process.env.CYPRESSBOUND_TRUST_PROXY,
  CURSOR_APP_ID: process.env.CURSOR_APP_ID,
  VERCEL: process.env.VERCEL,
  FLAGSHIP_OWNER_EMAILS: process.env.FLAGSHIP_OWNER_EMAILS,
  NODE_ENV: process.env.NODE_ENV,
};

function restoreEnv(name: keyof typeof previous) {
  const value = previous[name];
  if (value === undefined) delete (process.env as Record<string, string | undefined>)[name];
  else (process.env as Record<string, string | undefined>)[name] = value;
}

function setNodeEnv(value: string | undefined) {
  if (value === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
  else (process.env as Record<string, string | undefined>).NODE_ENV = value;
}

afterEach(async () => {
  restoreEnv("TRUST_PROXY");
  restoreEnv("CYPRESSBOUND_TRUST_PROXY");
  restoreEnv("CURSOR_APP_ID");
  restoreEnv("VERCEL");
  restoreEnv("FLAGSHIP_OWNER_EMAILS");
  restoreEnv("NODE_ENV");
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

describe("P0 live fixes", () => {
  it("trusts Grok Build forwarded origin and still rejects CSRF forgeries", async () => {
    delete process.env.TRUST_PROXY;
    delete process.env.CYPRESSBOUND_TRUST_PROXY;
    delete process.env.VERCEL;
    process.env.CURSOR_APP_ID = "app_cypressbound_live";

    const allowed = await requireSameOrigin(new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: {
        origin: "https://cypressbound.apps.grok.bot",
        host: "localhost:3000",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "cypressbound.apps.grok.bot",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(allowed).toBe(true);

    const evil = await mutationGuard(new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "localhost:3000",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "cypressbound.apps.grok.bot",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "{}",
    }));
    expect(evil?.status).toBe(403);
    expect(await evil!.json()).toMatchObject({ code: "CSRF_FAILED" });

    const tlsTerminated = await requireSameOrigin(new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: {
        origin: "https://cypressbound.apps.grok.bot",
        host: "cypressbound.apps.grok.bot",
        "sec-fetch-site": "same-origin",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(tlsTerminated).toBe(true);

    const nullOrigin = await requireSameOrigin(new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: {
        origin: "null",
        host: "cypressbound.apps.grok.bot",
        "sec-fetch-site": "same-origin",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(nullOrigin).toBe(false);

    const crossSite = await requireSameOrigin(new Request("http://localhost:3000/api/onboarding", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        host: "cypressbound.apps.grok.bot",
        "sec-fetch-site": "cross-site",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(crossSite).toBe(false);

    delete process.env.CURSOR_APP_ID;
    delete process.env.TRUST_PROXY;
    const edgeAllowed = await mutationGuard(new Request("http://127.0.0.1:3000/api/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://cypressbound.apps.grok.bot",
        host: "127.0.0.1:3000",
        referer: "https://cypressbound.apps.grok.bot/",
        "sec-fetch-site": "same-origin",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "{}",
    }));
    expect(edgeAllowed).toBeNull();

    const edgeForwarded = await mutationGuard(new Request("http://127.0.0.1:3000/api/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://cypressbound.apps.grok.bot",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "cypressbound.apps.grok.bot",
        "sec-fetch-site": "same-origin",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "{}",
    }));
    expect(edgeForwarded).toBeNull();

    const edgeEvil = await mutationGuard(new Request("http://127.0.0.1:3000/api/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.com",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "evil.com",
        "sec-fetch-site": "same-origin",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: "{}",
    }));
    expect(edgeEvil?.status).toBe(403);
    expect(await edgeEvil!.json()).toMatchObject({ code: "CSRF_FAILED" });

    const edgeMissingHeader = await mutationGuard(new Request("http://127.0.0.1:3000/api/onboarding", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://cypressbound.apps.grok.bot",
        host: "127.0.0.1:3000",
        "sec-fetch-site": "same-origin",
      },
      body: "{}",
    }));
    expect(edgeMissingHeader?.status).toBe(403);
    expect(await edgeMissingHeader!.json()).toMatchObject({ code: "CSRF_FAILED", reason: "csrf-header absent" });

    const spoofedLocal = await requireSameOrigin(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        host: "127.0.0.1:43123",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
        "x-cypressbound-csrf": "cypressbound",
      },
    }));
    expect(spoofedLocal).toBe(false);
  });

  it("lets only allowlisted owner emails claim flagship, and blocks team admins, members, and keys", () => {
    delete process.env.FLAGSHIP_OWNER_EMAILS;
    for (const email of [
      "aaron@rampartvigilancepublishing.com",
      "kerri@rampartvigilancepublishing.com",
      "aaron@cypressbound.com",
      "kerri@cypressbound.com",
      "theprintedpageingram@gmail.com",
      "thursday7854@aol.com",
    ]) {
      expect(canClaimFlagship(email)).toBe(true);
      expect(canIdentityClaimFlagship({ email, kind: "person", verified: true, emailVerified: true, appVisibility: "team", teamRole: "member" })).toBe(true);
      expect(canIdentityClaimFlagship({ email, kind: "person", verified: true, emailVerified: false, appVisibility: "team", teamRole: "member" })).toBe(false);
    }

    expect(canIdentityClaimFlagship({
      email: "aaron.cursor@example.com",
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
      email: "teammate@example.com",
      kind: "person",
      appVisibility: "team",
      teamRole: "member",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "",
      kind: "key",
      appVisibility: "team",
      teamRole: "service",
    })).toBe(false);
    expect(canIdentityClaimFlagship({
      email: "bot@example.com",
      kind: "key",
      appVisibility: "private",
    })).toBe(false);
  });

  it("returns signed-in email on onboarding and lets only a listed owner email claim The Printed Page", async () => {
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
      viewerName: "Dev Viewer",
    });

    const blocked = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ action: "claim-flagship" }),
    }));
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ error: "This account cannot claim the flagship store." });

    process.env.FLAGSHIP_OWNER_EMAILS = "dev@example.com";
    const listed = await GET(new Request("http://127.0.0.1:43123/api/onboarding"));
    expect(await listed.json()).toMatchObject({ canClaimFlagship: true, viewerEmail: "dev@example.com" });
    const claimed = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({ action: "claim-flagship" }),
    }));
    expect(claimed.status).toBe(200);
    expect(await claimed.json()).toMatchObject({ ok: true, claimed: "flagship" });
  });

  it("creates a store from display name and address when no web address is supplied", async () => {
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    await sql(`delete from stores where slug like 'hill-country-books%'`);

    expect(storeWebAddressFromName("Hill Country Books")).toBe("hill-country-books");

    const { POST } = await import("../src/app/api/onboarding/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({
        action: "provision",
        display_name: "Hill Country Books",
        address: "12 Main Street, Kerrville, TX 78028",
      }),
    }));
    expect(created.status).toBe(200);
    const body = await created.json() as { ok?: boolean; store?: { slug?: string; display_name?: string } };
    expect(body.ok).toBe(true);
    expect(body.store?.display_name).toBe("Hill Country Books");
    expect(body.store?.slug).toBe("hill-country-books");

    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    const duplicate = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
      body: JSON.stringify({
        action: "provision",
        display_name: "Hill Country Books",
        address: "99 Other Street",
      }),
    }));
    expect(duplicate.status).toBe(200);
    const duplicateBody = await duplicate.json() as { store?: { slug?: string } };
    expect(duplicateBody.store?.slug).toBe("hill-country-books-2");

    if (flagship) {
      await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    }
  });

  it("rejects simulated headerless onboarding in production without CURSOR_APP_ID or VERCEL", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.CURSOR_APP_ID;
    delete process.env.VERCEL;
    setNodeEnv("production");
    try {
      const { GET, POST } = await import("../src/app/api/onboarding/route");
      const loaded = await GET(new Request("http://127.0.0.1:43123/api/onboarding"));
      expect(loaded.status).toBe(401);
      const loadedBody = await loaded.json() as { error?: string; canClaimFlagship?: boolean; viewerEmail?: string };
      expect(loadedBody.error).toBe("Sign in with a verified store account.");
      expect(loadedBody.canClaimFlagship).toBeUndefined();
      expect(loadedBody.viewerEmail).toBeUndefined();
      expect(JSON.stringify(loadedBody)).not.toContain("DEV_VIEWER");
      expect(JSON.stringify(loadedBody)).not.toContain("dev@example.com");

      const created = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "claim-flagship" }),
      }));
      expect(created.status).toBe(401);
      const createdBody = await created.json() as { error?: string; canClaimFlagship?: boolean };
      expect(createdBody.error).toBe("Sign in with a verified store account.");
      expect(createdBody.canClaimFlagship).toBeUndefined();
      expect(created.status).not.toBe(200);
    } finally {
      setNodeEnv(previousNodeEnv);
    }
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
