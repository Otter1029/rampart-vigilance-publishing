// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomBytes } from "node:crypto";
import { sql, sqlOne } from "./db";
import { toCsv } from "./money";
import {
  deliveryNote,
  renderNewsletterPreviewHtml,
  type NewsletterBook,
  type NewsletterEvent,
} from "./newsletter-preview";
import { loadPublicBrandingBySlug } from "./branding";
import { runWithTenant } from "./tenant-context";

export type SubscriberStatus = "SUBSCRIBED" | "UNSUBSCRIBED";
export type SubscriberSource = "COUNTER" | "STOREFRONT" | "CUSTOMER_PROFILE" | "IMPORT";
export type CampaignStatus = "DRAFT" | "SENT" | "QUEUED" | "EXPORTED";
export type DeliveryMode = "PROVIDER" | "LOCAL_LOG" | "CSV_EXPORT";

export type NewsletterSubscriber = {
  id: string;
  store_id: string;
  customer_id: string | null;
  email: string;
  name: string | null;
  status: SubscriberStatus;
  source: SubscriberSource;
  unsubscribe_token: string;
  subscribed_at: string | null;
  unsubscribed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type NewsletterCampaign = {
  id: string;
  store_id: string;
  subject: string;
  body_markdown: string;
  featured_item_ids: NewsletterBook[];
  featured_events: NewsletterEvent[];
  status: CampaignStatus;
  delivery_mode: DeliveryMode | null;
  recipient_count: number;
  sent_by_sub: string | null;
  sent_by_name: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeNewsletterEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function normalizeSubscriberStatus(value: unknown): SubscriberStatus | "ALL" {
  const status = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (status === "SUBSCRIBED" || status === "UNSUBSCRIBED") return status;
  return "ALL";
}

export function newUnsubscribeToken(): string {
  return randomBytes(32).toString("base64url");
}

function asBooks(value: unknown): NewsletterBook[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (!id || !title) return [];
    return [{
      id,
      title,
      author: typeof row.author === "string" ? row.author : null,
      price_cents: typeof row.price_cents === "number" ? row.price_cents : null,
    }];
  }).slice(0, 12);
}

function asEvents(value: unknown): NewsletterEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (!title) return [];
    return [{
      title: title.slice(0, 120),
      date_text: typeof row.date_text === "string" ? row.date_text.trim().slice(0, 80) : "",
      note: typeof row.note === "string" ? row.note.trim().slice(0, 240) : "",
    }];
  }).slice(0, 12);
}

function publicSubscriber(row: NewsletterSubscriber) {
  return {
    id: row.id,
    customer_id: row.customer_id,
    email: row.email,
    name: row.name,
    status: String(row.status).toUpperCase() as SubscriberStatus,
    source: row.source,
    subscribed_at: row.subscribed_at,
    unsubscribed_at: row.unsubscribed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function publicCampaign(row: NewsletterCampaign) {
  return {
    ...row,
    status: String(row.status).toUpperCase() as CampaignStatus,
    featured_item_ids: asBooks(row.featured_item_ids),
    featured_events: asEvents(row.featured_events),
    delivery_note: deliveryNote(row.delivery_mode),
  };
}

export async function listSubscribers(storeId: string, status: unknown, query: unknown) {
  const filter = normalizeSubscriberStatus(status);
  const q = typeof query === "string" ? query.trim() : "";
  const rows = await sql<NewsletterSubscriber>(
    `select * from newsletter_subscribers
      where store_id = $1
        and ($2 = 'ALL' or upper(status) = $2)
        and ($3 = '' or email ilike $4 or coalesce(name, '') ilike $4)
      order by updated_at desc, email asc
      limit 500`,
    [storeId, filter, q, `%${q}%`],
  );
  return rows
    .map(publicSubscriber)
    .filter((row) => filter === "ALL" || row.status === filter);
}

export async function addSubscriber(input: {
  storeId: string;
  email: unknown;
  name?: unknown;
  source: SubscriberSource;
  customerId?: string | null;
  allowResubscribe: boolean;
}): Promise<{ subscriber: ReturnType<typeof publicSubscriber>; created: boolean }> {
  const email = normalizeNewsletterEmail(input.email);
  if (!email) {
    throw Object.assign(new Error("Enter a valid email address."), { status: 400 });
  }
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 120) || null : null;
  const existing = await sqlOne<NewsletterSubscriber>(
    `select * from newsletter_subscribers where store_id = $1 and email = $2`,
    [input.storeId, email],
  );
  if (existing) {
    if (String(existing.status).toUpperCase() === "UNSUBSCRIBED" && !input.allowResubscribe) {
      throw Object.assign(new Error("This email asked to leave the newsletter. Ask the store if you want to join again."), { status: 409 });
    }
    if (String(existing.status).toUpperCase() === "SUBSCRIBED") {
      return { subscriber: publicSubscriber(existing), created: false };
    }
    const updated = await sqlOne<NewsletterSubscriber>(
      `update newsletter_subscribers
          set status = 'SUBSCRIBED',
              name = coalesce($3, name),
              customer_id = coalesce($4, customer_id),
              source = $5,
              subscribed_at = now(),
              unsubscribed_at = null,
              updated_at = now()
        where store_id = $1 and id = $2
        returning *`,
      [input.storeId, existing.id, name, input.customerId ?? null, input.source],
    );
    return { subscriber: publicSubscriber(updated!), created: false };
  }
  const inserted = await sqlOne<NewsletterSubscriber>(
    `insert into newsletter_subscribers (
       store_id, customer_id, email, name, status, source, unsubscribe_token, subscribed_at
     ) values ($1,$2,$3,$4,'SUBSCRIBED',$5,$6, now())
     returning *`,
    [input.storeId, input.customerId ?? null, email, name, input.source, newUnsubscribeToken()],
  );
  return { subscriber: publicSubscriber(inserted!), created: true };
}

export async function setSubscriberStatus(storeId: string, id: string, status: SubscriberStatus) {
  const row = await sqlOne<NewsletterSubscriber>(
    `update newsletter_subscribers
        set status = $3,
            subscribed_at = case when $3 = 'SUBSCRIBED' then now() else subscribed_at end,
            unsubscribed_at = case when $3 = 'UNSUBSCRIBED' then now() else null end,
            updated_at = now()
      where store_id = $1 and id = $2
      returning *`,
    [storeId, id, status],
  );
  if (!row) throw Object.assign(new Error("That subscriber was not found."), { status: 404 });
  if (status === "UNSUBSCRIBED") {
    await sql(
      `update customer_accounts set newsletter_opt_in = false, updated_at = now()
        where store_id = $1 and email_normalized = $2`,
      [storeId, row.email],
    );
    await sql(
      `update customers set email_opt_in = false, marketing_opt_in = false, updated_at = now()
        where store_id = $1 and email_normalized = $2`,
      [storeId, row.email],
    );
  }
  return publicSubscriber(row);
}

export async function syncOptedInCustomers(storeId: string): Promise<{ added: number; skipped: number }> {
  const profiles = await sql<{ id: string; email_normalized: string; display_name: string | null }>(
    `select id, email_normalized, display_name
       from customers
      where store_id = $1
        and merged_into_customer_id is null
        and email_normalized is not null
        and (email_opt_in = true or marketing_opt_in = true)`,
    [storeId],
  );
  const accounts = await sql<{ customer_id: string | null; email_normalized: string; display_name: string | null }>(
    `select customer_id, email_normalized, display_name
       from customer_accounts
      where store_id = $1
        and deleted_at is null
        and newsletter_opt_in = true`,
    [storeId],
  );
  const seen = new Set<string>();
  let added = 0;
  let skipped = 0;
  const rows = [
    ...profiles.map((row) => ({ customerId: row.id, email: row.email_normalized, name: row.display_name })),
    ...accounts.map((row) => ({ customerId: row.customer_id, email: row.email_normalized, name: row.display_name })),
  ];
  for (const row of rows) {
    const email = normalizeNewsletterEmail(row.email);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    const existing = await sqlOne<{ status: string }>(
      `select status from newsletter_subscribers where store_id = $1 and email = $2`,
      [storeId, email],
    );
    if (existing && String(existing.status).toUpperCase() === "UNSUBSCRIBED") {
      skipped += 1;
      continue;
    }
    if (existing) {
      skipped += 1;
      continue;
    }
    await addSubscriber({
      storeId,
      email,
      name: row.name,
      source: "CUSTOMER_PROFILE",
      customerId: row.customerId,
      allowResubscribe: false,
    });
    added += 1;
  }
  return { added, skipped };
}

export async function exportSubscribedCsv(storeId: string): Promise<string> {
  const rows = await sql<NewsletterSubscriber>(
    `select * from newsletter_subscribers
      where store_id = $1 and upper(status) = 'SUBSCRIBED'
      order by email asc`,
    [storeId],
  );
  return toCsv(
    ["email", "name", "status", "source", "subscribed_at"],
    rows
      .filter((row) => String(row.status).toUpperCase() === "SUBSCRIBED")
      .map((row) => [row.email, row.name, "SUBSCRIBED", row.source, row.subscribed_at]),
  );
}

export async function countSubscribed(storeId: string): Promise<number> {
  const row = await sqlOne<{ count: string | number }>(
    `select count(*)::int as count from newsletter_subscribers where store_id = $1 and upper(status) = 'SUBSCRIBED'`,
    [storeId],
  );
  return Number(row?.count ?? 0);
}

async function snapshotBooks(storeId: string, value: unknown): Promise<NewsletterBook[]> {
  const requested = asBooks(value);
  const ids = Array.isArray(value)
    ? value.flatMap((item) => (typeof item === "string" ? [item] : []))
    : [];
  const wanted = [...new Set([...requested.map((book) => book.id), ...ids])].slice(0, 12);
  if (!wanted.length) return requested;
  const placeholders = wanted.map((_, index) => `$${index + 2}`).join(", ");
  const rows = await sql<{ id: string; title: string; author: string | null; retail_price_cents: number | null }>(
    `select id, title, author, retail_price_cents
       from catalog_items
      where store_id = $1 and archived_at is null and id in (${placeholders})`,
    [storeId, ...wanted],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return wanted.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    return [{ id: row.id, title: row.title, author: row.author, price_cents: row.retail_price_cents }];
  });
}

export async function saveCampaign(input: {
  storeId: string;
  id?: string | null;
  subject: unknown;
  body: unknown;
  featuredItems: unknown;
  featuredEvents: unknown;
}): Promise<NewsletterCampaign> {
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!subject) throw Object.assign(new Error("Add a subject line."), { status: 400 });
  if (!body) throw Object.assign(new Error("Write the newsletter message."), { status: 400 });
  const books = await snapshotBooks(input.storeId, input.featuredItems);
  const events = asEvents(input.featuredEvents);
  if (input.id) {
    const updated = await sqlOne<NewsletterCampaign>(
      `update newsletter_campaigns
          set subject = $3,
              body_markdown = $4,
              featured_item_ids = $5::jsonb,
              featured_events = $6::jsonb,
              updated_at = now()
        where store_id = $1 and id = $2 and status = 'DRAFT'
        returning *`,
      [input.storeId, input.id, subject, body, JSON.stringify(books), JSON.stringify(events)],
    );
    if (!updated) throw Object.assign(new Error("That draft was not found."), { status: 404 });
    return updated;
  }
  const created = await sqlOne<NewsletterCampaign>(
    `insert into newsletter_campaigns (store_id, subject, body_markdown, featured_item_ids, featured_events, status)
     values ($1,$2,$3,$4::jsonb,$5::jsonb,'DRAFT')
     returning *`,
    [input.storeId, subject, body, JSON.stringify(books), JSON.stringify(events)],
  );
  return created!;
}

export async function listCampaigns(storeId: string) {
  const rows = await sql<NewsletterCampaign>(
    `select * from newsletter_campaigns where store_id = $1 order by created_at desc limit 100`,
    [storeId],
  );
  return rows.map(publicCampaign);
}

export async function getCampaign(storeId: string, id: string) {
  const row = await sqlOne<NewsletterCampaign>(
    `select * from newsletter_campaigns where store_id = $1 and id = $2`,
    [storeId, id],
  );
  return row ? publicCampaign(row) : null;
}

export async function loadNewsletterStore(storeId: string) {
  return sqlOne<{
    id: string;
    slug: string;
    display_name: string;
    address: string;
    primary_hex: string;
    accent_hex: string;
    surface_hex: string;
    ink_hex: string;
  }>(
    `select s.id, s.slug, coalesce(b.display_name, s.display_name) as display_name, s.address,
            coalesce(b.primary_hex, '#173B2D') as primary_hex,
            coalesce(b.accent_hex, '#C59B27') as accent_hex,
            coalesce(b.surface_hex, '#F6F2E8') as surface_hex,
            coalesce(b.ink_hex, '#18221D') as ink_hex
       from stores s
       left join store_branding b on b.store_id = s.id
      where s.id = $1`,
    [storeId],
  );
}

export async function campaignPreviewHtml(storeId: string, campaign: NewsletterCampaign, origin: string) {
  const store = await loadNewsletterStore(storeId);
  if (!store) throw Object.assign(new Error("Store not found."), { status: 404 });
  const sample = await sqlOne<{ unsubscribe_token: string }>(
    `select unsubscribe_token from newsletter_subscribers
      where store_id = $1 and upper(status) = 'SUBSCRIBED'
      order by updated_at desc limit 1`,
    [storeId],
  );
  const token = sample?.unsubscribe_token || "preview";
  const unsubscribeUrl = `${origin}/api/public/${encodeURIComponent(store.slug)}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`;
  return renderNewsletterPreviewHtml({
    storeName: store.display_name,
    address: store.address,
    primary: store.primary_hex,
    accent: store.accent_hex,
    surface: store.surface_hex,
    ink: store.ink_hex,
    subject: campaign.subject,
    body: campaign.body_markdown,
    books: asBooks(campaign.featured_item_ids),
    events: asEvents(campaign.featured_events),
    unsubscribeUrl,
  });
}

async function dispatchProvider(input: {
  storeName: string;
  subject: string;
  htmlFor: (unsubscribeUrl: string) => string;
  recipients: Array<{ email: string; name: string | null; unsubscribeUrl: string }>;
}): Promise<boolean> {
  const webhook = process.env.NEWSLETTER_WEBHOOK_URL?.trim() ?? "";
  const resend = process.env.RESEND_API_KEY?.trim() ?? "";
  if (!webhook && !resend) return false;
  if (webhook) {
    const response = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        store: input.storeName,
        subject: input.subject,
        recipients: input.recipients.map((row) => ({
          email: row.email,
          name: row.name,
          html: input.htmlFor(row.unsubscribeUrl),
          unsubscribe_url: row.unsubscribeUrl,
        })),
      }),
    });
    if (!response.ok) throw Object.assign(new Error("The store email sender did not accept this newsletter."), { status: 502 });
    return true;
  }
  for (const recipient of input.recipients) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${resend}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.NEWSLETTER_FROM_EMAIL?.trim() || "CypressBound <newsletter@cypressbound.com>",
        to: [recipient.email],
        subject: input.subject,
        html: input.htmlFor(recipient.unsubscribeUrl),
      }),
    });
    if (!response.ok) throw Object.assign(new Error("The store email sender did not accept this newsletter."), { status: 502 });
  }
  return true;
}

export async function sendCampaign(input: {
  storeId: string;
  campaignId: string;
  userSub: string;
  userName: string;
  origin: string;
}) {
  const campaign = await sqlOne<NewsletterCampaign>(
    `select * from newsletter_campaigns where store_id = $1 and id = $2`,
    [input.storeId, input.campaignId],
  );
  if (!campaign) throw Object.assign(new Error("That newsletter was not found."), { status: 404 });
  const recipients = await sql<NewsletterSubscriber>(
    `select * from newsletter_subscribers where store_id = $1 and upper(status) = 'SUBSCRIBED' order by email asc`,
    [input.storeId],
  );
  if (recipients.length === 0) {
    throw Object.assign(new Error("No one is opted in yet. Add a subscribed reader before sending."), { status: 400 });
  }
  const store = await loadNewsletterStore(input.storeId);
  if (!store) throw Object.assign(new Error("Store not found."), { status: 404 });
  await sql(`delete from newsletter_campaign_recipients where store_id = $1 and campaign_id = $2`, [input.storeId, campaign.id]);
  for (const recipient of recipients) {
    await sql(
      `insert into newsletter_campaign_recipients (store_id, campaign_id, subscriber_id, email, name, unsubscribe_token)
       values ($1,$2,$3,$4,$5,$6)`,
      [input.storeId, campaign.id, recipient.id, recipient.email, recipient.name, recipient.unsubscribe_token],
    );
  }
  const htmlFor = (unsubscribeUrl: string) => renderNewsletterPreviewHtml({
    storeName: store.display_name,
    address: store.address,
    primary: store.primary_hex,
    accent: store.accent_hex,
    surface: store.surface_hex,
    ink: store.ink_hex,
    subject: campaign.subject,
    body: campaign.body_markdown,
    books: asBooks(campaign.featured_item_ids),
    events: asEvents(campaign.featured_events),
    unsubscribeUrl,
  });
  const sent = await dispatchProvider({
    storeName: store.display_name,
    subject: campaign.subject,
    htmlFor,
    recipients: recipients.map((row) => ({
      email: row.email,
      name: row.name,
      unsubscribeUrl: `${input.origin}/api/public/${encodeURIComponent(store.slug)}/newsletter/unsubscribe?token=${encodeURIComponent(row.unsubscribe_token)}`,
    })),
  });
  const mode: DeliveryMode = sent ? "PROVIDER" : "LOCAL_LOG";
  if (!sent) {
    console.info(`newsletter local log store=${store.slug} campaign=${campaign.id} recipients=${recipients.length}`);
  }
  const updated = await sqlOne<NewsletterCampaign>(
    `update newsletter_campaigns
        set status = 'SENT',
            delivery_mode = $3,
            recipient_count = $4,
            sent_by_sub = $5,
            sent_by_name = $6,
            sent_at = now(),
            updated_at = now()
      where store_id = $1 and id = $2
      returning *`,
    [input.storeId, campaign.id, mode, recipients.length, input.userSub, input.userName],
  );
  return publicCampaign(updated!);
}

export async function markCampaignExported(storeId: string, campaignId: string, count: number) {
  const updated = await sqlOne<NewsletterCampaign>(
    `update newsletter_campaigns
        set status = case when status = 'DRAFT' then 'EXPORTED' else status end,
            delivery_mode = case when status = 'DRAFT' then 'CSV_EXPORT' else delivery_mode end,
            recipient_count = case when status = 'DRAFT' then $3 else recipient_count end,
            updated_at = now()
      where store_id = $1 and id = $2
      returning *`,
    [storeId, campaignId, count],
  );
  return updated ? publicCampaign(updated) : null;
}

export function unsubscribePage(storeName: string, address: string, message: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Newsletter</title></head>
<body style="margin:0;background:#F6F2E8;color:#173B2D;font-family:Georgia,serif;">
  <main style="max-width:560px;margin:48px auto;padding:24px;background:#fffdf8;border:1px solid #e2d8c8;border-radius:16px;">
    <p style="margin:0;color:#C59B27;letter-spacing:0.04em;">CypressBound</p>
    <h1 style="margin:8px 0 12px;">${escapeForPage(storeName)}</h1>
    <p>${escapeForPage(message)}</p>
    <footer style="margin-top:24px;color:#6d6458;font-size:14px;">
      <p>${escapeForPage(address)}</p>
    </footer>
  </main>
</body></html>`;
}

function escapeForPage(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function withPublicNewsletterStore<T>(
  storeSlug: string,
  fn: (store: { id: string; slug: string; display_name: string; address: string }) => Promise<T>,
): Promise<T | null> {
  const branding = await loadPublicBrandingBySlug(storeSlug);
  if (!branding) return null;
  return runWithTenant(
    { userSub: `public-newsletter:${branding.store_id}`, storeId: branding.store_id, role: "PUBLIC" },
    () => fn({
      id: branding.store_id,
      slug: branding.slug,
      display_name: branding.display_name,
      address: branding.address,
    }),
  );
}

export async function unsubscribeByToken(storeId: string, token: string) {
  const clean = token.trim();
  if (!clean || clean === "preview") return null;
  const row = await sqlOne<NewsletterSubscriber>(
    `select * from newsletter_subscribers where store_id = $1 and unsubscribe_token = $2`,
    [storeId, clean],
  );
  if (!row) return null;
  if (String(row.status).toUpperCase() !== "UNSUBSCRIBED") {
    await setSubscriberStatus(storeId, row.id, "UNSUBSCRIBED");
  }
  return row;
}
