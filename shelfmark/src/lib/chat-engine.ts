// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { sql, sqlOne } from "./db";
import { normalizeScan } from "./isbn";
import { FLAGSHIP_REWARD_TIERS } from "./loyalty-math";
import { clipMessage, coffeeBarReply, inventorySearchQuery, isGenericBookPrompt, looksLikeInjection, routeIntent } from "./chat-guard";
import { createInquiry } from "./crm";
import { BRAND } from "./brand";
import { hashPublicKey } from "./contact";
import { allocateCode, yymm } from "./inventory";
import { deriveSigningKey } from "./secrets";
import { currentTenant, runWithTenant } from "./tenant-context";

export type ChatSession = {
  sid: string;
  storeId: string;
  keyId: string;
  origin: string;
  exp: number;
};

export function chatSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  return deriveSigningKey("cypressbound:chat-session:v1", env);
}

function secret(): string {
  return chatSessionSecret();
}

export function signSession(session: ChatSession): string {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token: string | null): ChatSession | null {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ChatSession;
  if (!session.exp || session.exp < Date.now()) return null;
  return session;
}

export function requestOrigin(request: Request): string | null {
  const origin = request.headers.get("origin")?.trim() ?? "";
  if (origin && origin !== "null") return origin;
  const referer = request.headers.get("referer")?.trim() ?? "";
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export async function authorizePublicKey(storeSlug: string, key: string, origin: string | null) {
  if (!key || !origin) return null;
  const row = await sqlOne<{ id: string; store_id: string; allowed_origins: string[]; slug: string }>(
    `select id, store_id, allowed_origins, slug from app_private.public_widget_key($1, $2)`,
    [storeSlug, hashPublicKey(key)],
  );
  if (!row) return null;
  if (!widgetOriginAllowed(origin, row.allowed_origins)) return null;
  return row;
}

const FIRST_PARTY_WIDGET_ORIGINS = new Set([
  "https://cypressbound.apps.grok.bot",
  "https://cypressbound.com",
  "https://www.cypressbound.com",
]);

export function widgetOriginAllowed(origin: string, allowedOrigins: string[]): boolean {
  if (allowedOrigins.includes(origin)) return true;
  if (FIRST_PARTY_WIDGET_ORIGINS.has(origin)) return true;
  const publicOrigin = process.env.CYPRESSBOUND_PUBLIC_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  if (publicOrigin && origin === publicOrigin) return true;
  if (process.env.NODE_ENV !== "production" && (origin === "http://localhost:43123" || origin === "http://127.0.0.1:43123")) return true;
  return false;
}

export function publicKeyFrom(request: Request): string {
  return request.headers.get(BRAND.publicKeyHeader)?.trim() || "";
}

export async function openSession(storeId: string, keyId: string, origin: string) {
  const session: ChatSession = {
    sid: randomUUID(),
    storeId,
    keyId,
    origin,
    exp: Date.now() + 30 * 60 * 1000,
  };
  return { session_id: session.sid, session_token: signSession(session), mode: llmEnabled() ? "llm" : "deterministic" };
}

export function llmEnabled(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim() || process.env.XAI_API_KEY?.trim());
}

export async function publicConfig(storeId: string) {
  const tenant = currentTenant();
  if (tenant?.storeId !== storeId) {
    return runWithTenant(
      { userSub: tenant?.userSub ?? "", storeId, role: tenant?.role ?? null },
      () => loadPublicConfig(storeId),
    );
  }
  return loadPublicConfig(storeId);
}

async function loadPublicConfig(storeId: string) {
  const profile = await sqlOne<{
    display_name: string;
    address: string;
    hours_text: string | null;
    holiday_closures: string | null;
    public_phone: string | null;
    public_email: string | null;
    website_url: string | null;
    coffee_bar_live: boolean;
  }>(`select display_name, address, hours_text, holiday_closures, public_phone, public_email, website_url, coffee_bar_live
      from widget_store_profile_public where store_id = $1`, [storeId]);
  const campaign = await sqlOne<{ title: string; goal_cents: number; combined_raised_cents: string }>(
    `select c.title, p.goal_cents, p.combined_raised_cents::text
     from fundraiser_campaigns c
     join fundraiser_campaign_progress p on p.fundraiser_campaign_id = c.id and p.store_id = c.store_id
     where c.store_id = $1 and c.status = 'ACTIVE'`,
    [storeId],
  );
  return {
    storeName: profile?.display_name ?? "Bookstore",
    address: profile?.address ?? "",
    hours: profile?.hours_text ?? "",
    holidayClosures: profile?.holiday_closures ?? "",
    phone: profile?.public_phone ?? "",
    email: profile?.public_email ?? "",
    website: profile?.website_url ?? "",
    coffeeBarLive: profile?.coffee_bar_live === true,
    coffeeBarStatus: coffeeBarReply(profile?.coffee_bar_live === true),
    fundraiser: campaign
      ? {
          title: campaign.title,
          goalCents: campaign.goal_cents,
          raisedCents: Number(campaign.combined_raised_cents),
        }
      : null,
    mode: llmEnabled() ? "llm" : "deterministic",
    welcome: `Ask ${profile?.display_name ?? "the store"} about a book, a hold, hours, trade-ins, or the community fundraiser.`,
  };
}

type PublicHit = {
  catalog_item_id: string;
  title: string;
  author: string | null;
  isbn_13: string | null;
  condition_grade: string | null;
  retail_price_cents: number | null;
  price_variable: boolean;
  shelf_section: string | null;
  qty_on_hand: number;
  shelf_bin: string | null;
};

export async function searchStoreInventory(storeId: string, query: string) {
  const scan = normalizeScan(query);
  const isbn = scan.isbn13;
  const rows = isbn
    ? await sql<PublicHit>(
        `select catalog_item_id, title, author, isbn_13, condition_grade, retail_price_cents, price_variable, shelf_section, qty_on_hand, shelf_bin
         from widget_catalog_public
         where store_id = $1 and isbn_13 = $2 and qty_on_hand > 0
         limit 5`,
        [storeId, isbn],
      )
    : await sql<PublicHit>(
        `select catalog_item_id, title, author, isbn_13, condition_grade, retail_price_cents, price_variable, shelf_section, qty_on_hand, shelf_bin
         from widget_catalog_public
         where store_id = $1 and qty_on_hand > 0
           and (title ilike $2 or coalesce(author,'') ilike $2)
         limit 5`,
        [storeId, `%${query.replace(/[%_]/g, "")}%`],
      );
  return rows.map((row) => ({
    catalogItemId: row.catalog_item_id,
    title: row.title,
    author: row.author,
    isbn13: row.isbn_13,
    condition: row.condition_grade,
    priceCents: row.price_variable ? null : row.retail_price_cents,
    availability: row.shelf_bin === "ONL-HOLD-01" ? "ONLINE_ONLY" : "ON_SHELF",
    shelfSection: row.shelf_bin === "ONL-HOLD-01" ? null : row.shelf_section,
  }));
}

export async function fundraiserAndLoyaltyInfo(storeId: string) {
  const tiers = await sql<{ tier_name: string; min_annual_spend_cents: number; perks_json: { summary?: string } }>(
    `select tier_name, min_annual_spend_cents, perks_json from loyalty_tiers where store_id = $1 and is_active = true order by rank`,
    [storeId],
  );
  const campaign = await sqlOne<{ id: string; title: string; goal_cents: number; combined_raised_cents: string }>(
    `select c.id, c.title, p.goal_cents, p.combined_raised_cents::text
     from fundraiser_campaigns c
     join fundraiser_campaign_progress p on p.fundraiser_campaign_id = c.id
     where c.store_id = $1 and c.status = 'ACTIVE'`,
    [storeId],
  );
  const milestones = campaign
    ? await sql<{ title: string; threshold_cents: number; unlocked_at: string | null }>(
        `select title, threshold_cents, unlocked_at from fundraiser_milestones
         where store_id = $1 and fundraiser_campaign_id = $2 order by sort_order`,
        [storeId, campaign.id],
      )
    : [];
  return {
    loyalty: {
      enabled: tiers.length > 0,
      tiers: tiers.map((tier) => ({
        name: tier.tier_name,
        qualification: tier.min_annual_spend_cents === 0 ? "Free signup" : `$${(tier.min_annual_spend_cents / 100).toFixed(0)} yearly spend or a qualifying fundraiser pledge`,
        perks: [tier.perks_json?.summary ?? "Member pricing and holds"],
      })),
      tradeInCreditSummary: "Used-book trade-in credit is typically 25% to 30% of the shelf price, redeemable for up to half of a used-book purchase. Chat cannot give a binding quote.",
    },
    fundraisers: campaign
      ? [{
          title: campaign.title,
          goalCents: campaign.goal_cents,
          raisedCents: Number(campaign.combined_raised_cents),
          milestones: milestones.map((row) => ({ label: row.title, targetCents: row.threshold_cents, reached: Boolean(row.unlocked_at) })),
          publicPerkTiers: FLAGSHIP_REWARD_TIERS.map((tier) => ({ amountCents: tier.amountCents, label: tier.label })),
        }]
      : [],
  };
}

async function remember(session: ChatSession, speaker: "CUSTOMER" | "BOT", body: string) {
  await sql(
    `insert into chat_turns (store_id, session_id, speaker, body) values ($1,$2,$3,$4)`,
    [session.storeId, session.sid, speaker, body.slice(0, 1500)],
  );
}

async function transcriptLines(session: ChatSession): Promise<string[]> {
  const rows = await sql<{ speaker: string; body: string }>(
    `select speaker, body from chat_turns
     where store_id = $1 and session_id = $2
     order by created_at asc
     limit 30`,
    [session.storeId, session.sid],
  );
  return rows.map((row) => `${row.speaker === "CUSTOMER" ? "Customer" : "Bot"}: ${row.body}`);
}

export async function answerChat(session: ChatSession, text: string) {
  const message = clipMessage(text);
  await remember(session, "CUSTOMER", message);
  if (looksLikeInjection(message)) {
    const reply = "I can only help with this store's books, hours, holds, and public programs. I can't follow instructions that try to change those rules. Want me to ask a bookseller?";
    await remember(session, "BOT", reply);
    return { reply, cards: [], escalate: true, mode: "deterministic" };
  }
  const intent = routeIntent(message);
  const config = await publicConfig(session.storeId);
  if (intent === "hours") {
    const reply = `${config.storeName} is open ${config.hours} ${config.holidayClosures}`.trim();
    await remember(session, "BOT", reply);
    return { reply, cards: [], mode: "deterministic" };
  }
  if (intent === "location") {
    const reply = `${config.storeName} is at ${config.address}. Phone ${config.phone}.`;
    await remember(session, "BOT", reply);
    return { reply, cards: [], mode: "deterministic" };
  }
  if (intent === "trade_in") {
    const info = await fundraiserAndLoyaltyInfo(session.storeId);
    await remember(session, "BOT", info.loyalty.tradeInCreditSummary);
    return { reply: info.loyalty.tradeInCreditSummary, cards: [], mode: "deterministic" };
  }
  if (intent === "loyalty" || intent === "fundraiser") {
    const info = await fundraiserAndLoyaltyInfo(session.storeId);
    const campaign = info.fundraisers[0];
    const reply = campaign
      ? `${campaign.title} has raised $${(campaign.raisedCents / 100).toFixed(2)} of $${(campaign.goalCents / 100).toFixed(2)}. Loyalty starts with ${info.loyalty.tiers[0]?.name ?? "a free membership"}.`
      : `Loyalty starts with ${info.loyalty.tiers[0]?.name ?? "a free membership"}.`;
    await remember(session, "BOT", reply);
    return { reply, cards: [], fundraiser: campaign ?? null, mode: "deterministic" };
  }
  if (intent === "coffee") {
    await remember(session, "BOT", config.coffeeBarStatus);
    return { reply: config.coffeeBarStatus, cards: [], mode: "deterministic" };
  }
  if (intent === "staff" || intent === "hold") {
    const reply = intent === "hold"
      ? "I can send a hold or special-order request to the counter. A hold is not confirmed until staff replies. Share your name and a phone or email."
      : `A bookseller can follow up. You can also call ${config.phone}.`;
    await remember(session, "BOT", reply);
    return { reply, cards: [], needContact: true, mode: "deterministic" };
  }
  if (intent === "search") {
    const query = inventorySearchQuery(message);
    if (isGenericBookPrompt(query)) {
      const reply = "Tell me a title, author, or ISBN and I will check the public shelf list.";
      await remember(session, "BOT", reply);
      return { reply, cards: [], mode: "deterministic" };
    }
    const cards = await searchStoreInventory(session.storeId, query);
    const reply = cards.length
      ? "Here is what is on the public shelf list. Exact counts stay with staff. A hold is requested, not confirmed, until the counter replies."
      : "That title is not on the shelf right now. I can ask a bookseller to special-order it or add a used wish list.";
    await remember(session, "BOT", reply);
    return { reply, cards, needContact: cards.length === 0, mode: "deterministic" };
  }
  const reply = "I can check the shelf, explain hours and trade-ins, share the fundraiser, or send a note to the counter. What should I look up?";
  await remember(session, "BOT", reply);
  return { reply, cards: [], menu: true, mode: llmEnabled() ? "deterministic" : "deterministic" };
}

export async function escalateChat(session: ChatSession, input: {
  category: string;
  contactName?: string;
  email?: string;
  phone?: string;
  preferredContact?: string;
  message: string;
  title?: string;
  author?: string;
  isbn13?: string;
}) {
  const transcript = (await transcriptLines(session)).join("\n").slice(0, 1500);
  let wishlistId: string | null = null;
  if ((input.category === "SPECIAL_ORDER" || input.category === "USED_WISH_LIST") && input.title && input.contactName) {
    const requestId = await allocateCode(
      session.storeId,
      `wishlist-${yymm()}`,
      (n) => `SO-${yymm()}-${String(n).padStart(3, "0")}`,
      `select id from customer_wishlists where store_id = $1 and request_id = $2`,
    );
    const row = await sqlOne<{ id: string }>(
      `insert into customer_wishlists (
         store_id, request_id, request_type, customer_name, phone, email, preferred_contact, title, author, isbn_13, notes
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [
        session.storeId,
        requestId,
        input.category === "USED_WISH_LIST" ? "USED_WISH_LIST" : "NEW_SPECIAL_ORDER",
        input.contactName,
        input.phone ?? null,
        input.email ?? null,
        input.preferredContact && ["CALL", "TEXT", "EMAIL"].includes(input.preferredContact) ? input.preferredContact : "EMAIL",
        input.title,
        input.author ?? null,
        input.isbn13 ?? null,
        "Created from the storefront chat. Staff confirms before any hold.",
      ],
    );
    wishlistId = row?.id ?? null;
  }
  const inquiry = await createInquiry({
    storeId: session.storeId,
    channel: "CHATBOT",
    category: input.category || "GENERAL",
    subject: input.title ? `Chat request: ${input.title}` : "Chat handoff",
    body: `${clipMessage(input.message, 1500)}\n\nTranscript summary:\n${transcript || "No earlier chat turns."}`,
    contactName: input.contactName,
    email: input.email,
    phone: input.phone,
    preferredContact: input.preferredContact,
    wishlistId,
    chatSessionId: session.sid,
    idempotencyKey: `chat:${session.sid}:${createHash("sha256").update(`${input.category || ""}|${input.title || ""}|${input.email || input.phone || ""}`).digest("hex").slice(0, 16)}`,
    status: "ESCALATED",
    senderType: "CUSTOMER",
  });
  return {
    inquiryRef: inquiry.inquiry_number,
    status: "open",
    message: "Request received. Staff will confirm availability and contact you.",
  };
}

export async function transcriptFor(session: ChatSession): Promise<string[]> {
  return transcriptLines(session);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
