// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile, stat } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { safeHttpsUrl } from "../src/lib/channels";
import { embedSnippet } from "../src/lib/embed-snippets";
import { embedRequestOrigin, headerPublicKey } from "../src/lib/embed-public";
import { defaultCaption, handoffUrl, assertDraftOnly } from "../src/lib/social-share";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";

async function migratedDb() {
  const db = new PGlite();
  for (const file of [
    "001_init.sql",
    "002_online_price_and_images.sql",
    "003_crm_chat_loyalty_fundraiser.sql",
    "004_release_gate_m2.sql",
    "005_flagship_public_email.sql",
    "006_widget_key_plain.sql",
    "007_m3_square_sync_and_api.sql",
    "008_m4_customer_portal.sql",
    "009_m4_app_role_grants.sql",
    "010_m5_website_social_embeds.sql",
    "011_m5_channel_rls_writes.sql",
    "012_m6_white_label.sql",
    "013_m7_store_cutover_and_exports.sql",
    "014_m7_scan_idempotency_and_quarantine_scope.sql",
    "015_public_rate_limits.sql",
  ]) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

describe("milestone 5 embeds, channels, and draft-only share", () => {
  it("accepts https links and rejects http, javascript, and data URLs", () => {
    expect(safeHttpsUrl("https://www.theprintedpage-ingram.com/")).toBe("https://www.theprintedpage-ingram.com/");
    expect(safeHttpsUrl("http://example.com")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("data:text/html,hi")).toBeNull();
  });

  it("seeds flagship website and Facebook as public and leaves Instagram off", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const channels = await sql<{ kind: string; url: string; is_public: boolean; is_enabled: boolean }>(
      `select kind, url, is_public, is_enabled from store_channels where store_id = $1 order by sort_order`,
      [store!.id],
    );
    expect(channels.find((row) => row.kind === "WEBSITE")).toMatchObject({
      url: "https://www.theprintedpage-ingram.com/",
      is_public: true,
    });
    expect(channels.find((row) => row.kind === "FACEBOOK")?.url).toContain("61575443351931");
    expect(channels.some((row) => row.kind === "INSTAGRAM" && row.is_enabled)).toBe(false);
  });

  it("forces row security on channel and social draft tables", async () => {
    const db = await migratedDb();
    const rows = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('store_channels','store_announcements','store_social_drafts','store_social_connectors')`,
    );
    expect(rows.rows).toHaveLength(4);
    expect(rows.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);
    await db.close();
  });

  it("hides another store channel when tenant context is set", async () => {
    const db = await migratedDb();
    const a = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('chan-a','A','A','A') returning id`);
    const b = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('chan-b','B','B','B') returning id`);
    await db.query(
      `insert into store_memberships (user_sub, store_id, role) values ('user:a', $1, 'OWNER'), ('user:b', $2, 'OWNER')`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.query(
      `insert into store_channels (store_id, kind, label, url, is_public, is_enabled) values ($1,'WEBSITE','Website','https://a.example/',true,true), ($2,'WEBSITE','Website','https://b.example/',true,true)`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [a.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:a', false)`);
    const visible = await db.query<{ url: string }>(`select url from store_channels order by url`);
    expect(visible.rows.map((row) => row.url)).toEqual(["https://a.example/"]);
    await db.close();
  });

  it("locks social connectors to draft-only and keeps drafts unpublished", async () => {
    const db = await migratedDb();
    const store = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('draft-store','D','D','D') returning id`);
    await expect(db.query(
      `insert into store_social_connectors (store_id, provider, draft_only_locked) values ($1,'BUFFER', false)`,
      [store.rows[0].id],
    )).rejects.toThrow();
    await db.query(
      `insert into store_social_connectors (store_id, provider, draft_only_locked) values ($1,'WEBHOOK', true)`,
      [store.rows[0].id],
    );
    await expect(db.query(
      `insert into store_social_drafts (store_id, source_kind, caption, status) values ($1,'NEW_ARRIVAL','Hello','PUBLISHED')`,
      [store.rows[0].id],
    )).rejects.toThrow();
    expect(() => assertDraftOnly(false)).toThrow(/draft-only/);
    await db.close();
  });

  it("keeps embed widgets under 35 KB and snippets on the public origin", async () => {
    for (const file of ["search.js", "fundraiser.js", "portal.js", "chat.js"]) {
      const info = await stat(`public/widget/v1/${file}`);
      expect(info.size).toBeLessThan(35 * 1024);
    }
    const snippet = embedSnippet("https://app.example", "the-printed-page-ingram", "wk_pub_test", "search");
    expect(snippet).toContain("https://app.example/widget/v1/search.js");
    expect(snippet).toContain("data-public-key");
    expect(snippet).not.toContain("?key=");
  });

  it("trusts only browser Origin or Referer for embed requests", () => {
    const bare = new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/embed/search", {
      headers: { host: "127.0.0.1:43123", "x-cypressbound-public-key": "wk_pub_header" },
    });
    expect(embedRequestOrigin(bare)).toBeNull();
    const headerOnly = new Request("https://app.example/api/public/the-printed-page-ingram/embed/search", {
      headers: { "x-cypressbound-embed-origin": "https://www.theprintedpage-ingram.com" },
    });
    expect(embedRequestOrigin(headerOnly)).toBeNull();
    const referer = new Request("https://app.example/api/public/the-printed-page-ingram/embed/search", {
      headers: { referer: "https://www.theprintedpage-ingram.com/books" },
    });
    expect(embedRequestOrigin(referer)).toBe("https://www.theprintedpage-ingram.com");
    const spoofed = new Request("https://app.example/api/public/the-printed-page-ingram/embed/search", {
      headers: {
        origin: "https://evil.example",
        "x-cypressbound-embed-origin": "https://www.theprintedpage-ingram.com",
      },
    });
    expect(embedRequestOrigin(spoofed)).toBeNull();
    const matched = new Request("https://app.example/api/public/the-printed-page-ingram/embed/search", {
      headers: {
        origin: "https://www.theprintedpage-ingram.com",
        "x-cypressbound-embed-origin": "https://www.theprintedpage-ingram.com",
      },
    });
    expect(embedRequestOrigin(matched)).toBe("https://www.theprintedpage-ingram.com");
  });

  it("reads embed keys from the header only and builds draft handoff links", () => {
    const request = new Request("https://app.example/api/public/the-printed-page-ingram/embed/search?key=leaked", {
      headers: { "x-cypressbound-public-key": "wk_pub_header" },
    });
    expect(headerPublicKey(request)).toBe("wk_pub_header");
    expect(new URL(request.url).searchParams.get("key")).toBe("leaked");
    expect(handoffUrl("X", "New arrival")).toContain("https://x.com/intent/post");
    expect(defaultCaption({ kind: "STAFF_PICK", storeName: "The Printed Page", title: "Lone Star", author: "T. R. Fehrenbach" })).toContain("Staff pick");
  });

  it("keeps embed routes free of wildcard CORS and query-string keys", async () => {
    const search = await readFile("src/app/api/public/[storeSlug]/embed/search/route.ts", "utf8");
    const helper = await readFile("src/lib/embed-public.ts", "utf8");
    expect(search).not.toContain("access-control-allow-origin\": \"*\"");
    expect(helper).toContain("Send the public key in the request header.");
    expect(helper).not.toContain("searchParams.get(\"key\")?.trim()");
    const widget = await readFile("src/app/api/widget-embed/route.ts", "utf8");
    expect(widget).not.toMatch(/update\s+store_public_keys/i);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
