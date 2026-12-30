// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { routeIntent } from "../src/lib/chat-guard";
import { csvEscape, tsvEscape } from "../src/lib/money";
import { recalcFromComp, marketplacePills } from "../src/lib/pricing-comps";
import { sniffImage } from "../src/lib/avatar";
import { hashPassword, verifyPassword, hashToken } from "../src/lib/customer-auth";
import { mutationGuard } from "../src/lib/request-guard";
import { ensureStoreReady } from "../src/lib/seed";
import { sqlOne } from "../src/lib/db";
import { grantCredit, redeemCredit } from "../src/lib/crm";
import { createInquiry } from "../src/lib/crm";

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

describe("milestone 4 customer portal and red team", () => {
  it("routes coffee fundraiser questions to the fundraiser before the coffee-bar reply", () => {
    expect(routeIntent("How is the coffee fundraiser going?")).toBe("fundraiser");
    expect(routeIntent("Is the coffee bar open?")).toBe("coffee");
    expect(routeIntent("Do you carry Lone Star?")).toBe("search");
    expect(routeIntent("store credit")).toBe("trade_in");
    expect(routeIntent("cash for used books")).toBe("trade_in");
    expect(routeIntent("sell my books")).toBe("trade_in");
  });

  it("neutralizes spreadsheet formulas and keeps numeric prices", () => {
    expect(csvEscape("=CMD()")).toBe("'=CMD()");
    expect(csvEscape("+1+1")).toBe("'+1+1");
    expect(csvEscape("-2+3")).toBe("'-2+3");
    expect(csvEscape("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvEscape("12.50")).toBe("12.50");
    expect(csvEscape(-150)).toBe("-150");
    expect(tsvEscape("=1+1")).toBe("'=1+1");
  });

  it("recalculates a trade-in offer from a manual competitor price", () => {
    const quote = recalcFromComp({ priceCents: 2400, grade: "VG", category: "CLASSICS_LITERARY", onHand: 0 });
    expect(quote.list_price_assumed).toBe(false);
    expect(quote.trade_in_credit_cents).toBeGreaterThan(0);
    expect(marketplacePills("9780306809422").map((pill) => pill.label)).toEqual(["Amazon", "AbeBooks", "eBay Sold", "ThriftBooks", "BookFinder"]);
  });

  it("accepts jpeg magic bytes and rejects svg markup", () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toBe("image/jpeg");
    expect(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
  });

  it("hashes customer passwords with scrypt and magic-link tokens with sha-256", async () => {
    const stored = await hashPassword("correct horse");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("wrong", stored)).toBe(false);
    expect(hashToken("abc")).toHaveLength(64);
  });

  it("rejects cross-site text/plain mutations", async () => {
    const blocked = await mutationGuard(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: { "content-type": "text/plain", origin: "https://evil.example", host: "127.0.0.1:43123" },
      body: "{}",
    }));
    expect(blocked?.status).toBe(415);
    const csrf = await mutationGuard(new Request("http://127.0.0.1:43123/api/catalog", {
      method: "POST",
      headers: { "content-type": "application/json", host: "127.0.0.1:43123" },
      body: "{}",
    }));
    expect(csrf?.status).toBe(403);
  });

  it("hides another store catalog row when tenant context is set", async () => {
    const db = await migratedDb();
    const a = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('store-a','A','A','A') returning id`);
    const b = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('store-b','B','B','B') returning id`);
    await db.query(
      `insert into catalog_items (store_id, item_type, sku, title, condition_grade, qty_on_hand) values ($1,'book_used','A-1','Alpha','VG',1), ($2,'book_used','B-1','Beta','VG',1)`,
      [a.rows[0].id, b.rows[0].id],
    );
    await db.exec("set role cypressbound_app");
    await db.query(`select set_config('app.current_store_id', $1, false)`, [a.rows[0].id]);
    await db.query(`select set_config('app.current_user_sub', 'user:a', false)`);
    const visible = await db.query<{ title: string }>(`select title from catalog_items order by title`);
    expect(visible.rows.map((row) => row.title)).toEqual(["Alpha"]);
    await db.close();
  });

  it("forces row security on core tables and chat turns", async () => {
    const db = await migratedDb();
    const rows = await db.query<{ relname: string; relforcerowsecurity: boolean }>(
      `select relname, relforcerowsecurity from pg_class where relname in ('stores','catalog_items','chat_turns','customer_accounts')`,
    );
    expect(rows.rows.every((row) => row.relforcerowsecurity)).toBe(true);
    await db.close();
  });

  it("redeems store credit under a row lock and keeps a second spend from going negative", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const customer = await sqlOne<{ id: string }>(
      `insert into customers (store_id, display_name, loyalty_enrolled) values ($1, 'Lock Tester', true) returning id`,
      [store!.id],
    );
    await grantCredit({
      storeId: store!.id,
      customerId: customer!.id,
      bucket: "LOYALTY_REWARD",
      entryType: "LOYALTY_REWARD",
      amountCents: 500,
      idempotencyKey: `grant-${customer!.id}`,
      actor: "user:dev",
    });
    const first = await redeemCredit({
      storeId: store!.id,
      customerId: customer!.id,
      bucket: "LOYALTY_REWARD",
      amountCents: 400,
      idempotencyKey: `redeem-a-${customer!.id}`,
      actor: "user:dev",
    });
    const second = await redeemCredit({
      storeId: store!.id,
      customerId: customer!.id,
      bucket: "LOYALTY_REWARD",
      amountCents: 400,
      idempotencyKey: `redeem-b-${customer!.id}`,
      actor: "user:dev",
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
  });

  it("keeps separate chat handoffs in one session from collapsing to one inquiry", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const sid = `sid-${Date.now()}`;
    const first = await createInquiry({
      storeId: store!.id,
      channel: "CHATBOT",
      category: "SPECIAL_ORDER",
      subject: "Chat request: Alpha",
      body: "Alpha",
      contactName: "Pat",
      email: "pat@example.com",
      chatSessionId: sid,
      idempotencyKey: `chat:${sid}:aaaaaaaaaaaaaaaa`,
    });
    const second = await createInquiry({
      storeId: store!.id,
      channel: "CHATBOT",
      category: "USED_WISH_LIST",
      subject: "Chat request: Beta",
      body: "Beta",
      contactName: "Pat",
      email: "pat@example.com",
      chatSessionId: sid,
      idempotencyKey: `chat:${sid}:bbbbbbbbbbbbbbbb`,
    });
    expect(first.inquiry_number).not.toBe(second.inquiry_number);
    const source = await readFile("src/lib/chat-engine.ts", "utf8");
    expect(source).toContain("sha256");
    expect(source).not.toContain("chat:${session.sid}:1");
  });

  it("consumes a customer magic link once and keeps the portal tables tenant scoped", async () => {
    const db = await migratedDb();
    const store = await db.query<{ id: string }>(`insert into stores (slug, display_name, legal_entity_name, address) values ('portal-store','Portal','Portal','A') returning id`);
    const account = await db.query<{ id: string }>(
      `insert into customer_accounts (store_id, email_normalized) values ($1, 'reader@example.com') returning id`,
      [store.rows[0].id],
    );
    await db.query(
      `insert into customer_magic_links (store_id, account_id, token_hash, expires_at) values ($1,$2,'abc', now() + interval '15 minutes')`,
      [store.rows[0].id, account.rows[0].id],
    );
    const first = await db.query(`update customer_magic_links set used_at = now() where token_hash = 'abc' and used_at is null returning id`);
    const second = await db.query(`update customer_magic_links set used_at = now() where token_hash = 'abc' and used_at is null returning id`);
    expect(first.rows).toHaveLength(1);
    expect(second.rows).toHaveLength(0);
    const forced = await db.query<{ relname: string; relforcerowsecurity: boolean }>(
      `select relname, relforcerowsecurity from pg_class where relname in ('customer_accounts','customer_magic_links','customer_refresh_tokens','customer_email_consent_events','isbn_market_comps')`,
    );
    expect(forced.rows.every((row) => row.relforcerowsecurity)).toBe(true);
    await db.close();
  });

  it("keeps preview token issuance read-only and widget reads free of origin writes", async () => {
    const tokenRoute = await readFile("src/app/api/v1/auth/token/route.ts", "utf8");
    expect(tokenRoute).toContain("PREVIEW_READ_ONLY");
    const widget = await readFile("src/app/api/widget-embed/route.ts", "utf8");
    expect(widget).not.toMatch(/update\s+store_public_keys/i);
    const jwt = await readFile("src/lib/api-auth.ts", "utf8");
    expect(jwt).not.toContain("jwt_hs256");
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
