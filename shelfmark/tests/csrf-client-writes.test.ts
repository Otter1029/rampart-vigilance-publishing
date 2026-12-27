// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CSRF_HEADER, CSRF_TOKEN, csrfFetch, withCsrfHeaders } from "../src/lib/csrf-fetch";
import { mutationGuard, requireSameOrigin } from "../src/lib/request-guard";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";

const SRC = path.resolve(__dirname, "../src");
const CLIENT_ROOTS = [
  path.join(SRC, "components"),
  path.join(SRC, "app"),
  path.join(SRC, "lib/mobile-bridge.ts"),
];
const MUTATING = /\bmethod\s*:\s*["'](POST|PUT|PATCH|DELETE)["']/i;

async function walk(target: string): Promise<string[]> {
  const stat = await readdir(target, { withFileTypes: true }).catch(() => null);
  if (!stat) return [target];
  const files: string[] = [];
  for (const entry of stat) {
    const next = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...await walk(next));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(next);
  }
  return files;
}

function isClientSource(file: string, text: string): boolean {
  if (file.includes(`${path.sep}app${path.sep}api${path.sep}`)) return false;
  if (file.endsWith(`${path.sep}lib${path.sep}mobile-bridge.ts`)) return true;
  if (file.includes(`${path.sep}components${path.sep}`)) return true;
  return text.includes('"use client"') || text.includes("'use client'");
}

const previousOwnerEmails = process.env.FLAGSHIP_OWNER_EMAILS;

async function restoreDevOwner() {
  clearTenantContext();
  if (previousOwnerEmails === undefined) delete process.env.FLAGSHIP_OWNER_EMAILS;
  else process.env.FLAGSHIP_OWNER_EMAILS = previousOwnerEmails;
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("CSRF header on browser writes", () => {
  it("attaches the CypressBound CSRF header on mutating csrfFetch calls", async () => {
    const headers = new Headers(withCsrfHeaders({ method: "POST", headers: { "content-type": "application/json" } }).headers);
    expect(headers.get(CSRF_HEADER)).toBe(CSRF_TOKEN);
    const getHeaders = new Headers(withCsrfHeaders({ method: "GET" }).headers);
    expect(getHeaders.get(CSRF_HEADER)).toBeNull();

    const original = globalThis.fetch;
    let seen = "";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen = new Headers(init?.headers).get(CSRF_HEADER) ?? "";
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      await csrfFetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(seen).toBe(CSRF_TOKEN);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("lets onboarding claim and create succeed with the CSRF header and rejects a missing header", async () => {
    process.env.FLAGSHIP_OWNER_EMAILS = "dev@example.com";
    await ensureStoreReady();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
    await sql(`delete from store_memberships where store_id = $1 or user_sub = $2`, [flagship!.id, "user:dev"]);

    const missing = await mutationGuard(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123" },
      body: "{}",
    }));
    expect(missing?.status).toBe(403);
    expect(await missing!.json()).toMatchObject({ code: "CSRF_FAILED", reason: "csrf-header absent" });

    const stripped = await requireSameOrigin(new Request("https://cypressbound.apps.grok.bot/api/onboarding", {
      method: "POST",
      headers: { host: "cypressbound.apps.grok.bot", [CSRF_HEADER]: CSRF_TOKEN },
    }));
    expect(stripped).toBe(true);

    const { POST } = await import("../src/app/api/onboarding/route");
    const blockedClaim = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "claim-flagship" }),
    }));
    expect(blockedClaim.status).toBe(403);
    expect(await blockedClaim.json()).toMatchObject({ code: "CSRF_FAILED", reason: "csrf-header absent" });

    const blockedCreate = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "create-store",
        display_name: "CSRF Books",
        address: "12 Main Street, Kerrville, TX 78028",
      }),
    }));
    expect(blockedCreate.status).toBe(403);
    expect(await blockedCreate.json()).toMatchObject({ code: "CSRF_FAILED", reason: "csrf-header absent" });

    const claimed = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", [CSRF_HEADER]: CSRF_TOKEN },
      body: JSON.stringify({ action: "claim-flagship" }),
    }));
    expect(claimed.status).toBe(200);
    expect(await claimed.json()).toMatchObject({ ok: true, claimed: "flagship" });

    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    await sql(`delete from stores where slug like 'csrf-books%'`);

    const created = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", [CSRF_HEADER]: CSRF_TOKEN },
      body: JSON.stringify({
        action: "create-store",
        display_name: "CSRF Books",
        address: "12 Main Street, Kerrville, TX 78028",
      }),
    }));
    const createdBody = await created.json() as { ok?: boolean; error?: string; store?: { slug?: string } };
    expect(created.status, createdBody.error ?? JSON.stringify(createdBody)).toBe(200);
    expect(createdBody.ok).toBe(true);
    expect(createdBody.store?.slug).toBe("csrf-books");

    await sql(`delete from store_memberships where user_sub = $1`, ["user:dev"]);
    const provisioned = await POST(new Request("http://127.0.0.1:43123/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", [CSRF_HEADER]: CSRF_TOKEN },
      body: JSON.stringify({
        action: "provision",
        display_name: "CSRF Books Two",
        address: "14 Main Street, Kerrville, TX 78028",
      }),
    }));
    expect(provisioned.status).toBe(200);
  });

  it("finds no client write fetch that omits the CypressBound CSRF header", async () => {
    const files = (await Promise.all(CLIENT_ROOTS.map((root) => walk(root)))).flat();
    const offenders: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      if (!isClientSource(file, text)) continue;
      const relative = path.relative(SRC, file);
      const rawFetch = [...text.matchAll(/(?<!csrf)(?<![\w.])fetch\s*\(/g)];
      if (rawFetch.length) offenders.push(`${relative}: raw fetch()`);
      if (/\bXMLHttpRequest\b/.test(text) || /\bsendBeacon\s*\(/.test(text)) {
        offenders.push(`${relative}: non-fetch write transport`);
      }
      if (!MUTATING.test(text)) continue;
      const usesHelper = text.includes("csrfFetch(") || text.includes(CSRF_HEADER);
      if (!usesHelper) offenders.push(`${relative}: mutating request without CSRF helper or header`);
      const blocks = text.split(/csrfFetch\s*\(|\bfetch\s*\(/);
      for (const block of blocks.slice(1)) {
        const window = block.slice(0, 500);
        if (!MUTATING.test(window)) continue;
        const viaHelper = text.includes("csrfFetch");
        const viaHeader = window.includes(CSRF_HEADER) || window.includes("CSRF_HEADER");
        if (!viaHelper && !viaHeader) offenders.push(`${relative}: mutating fetch omits ${CSRF_HEADER}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
