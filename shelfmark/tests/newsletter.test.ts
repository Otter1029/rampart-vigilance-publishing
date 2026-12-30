// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mutationGuard } from "../src/lib/request-guard";
import { renderNewsletterPreviewHtml } from "../src/lib/newsletter-preview";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";
import { exportedCellsAreSafe } from "../src/lib/export-validate";

const SRC = path.resolve(__dirname, "../src");

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function walk(target: string): Promise<string[]> {
  const entries = await readdir(target, { withFileTypes: true }).catch(() => null);
  if (!entries) return [target];
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...await walk(next));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(next);
  }
  return files;
}

async function restoreDevOwner() {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("newsletter distribution", () => {
  it("adds, lists, filters, and rejects a duplicate email", async () => {
    await restoreDevOwner();
    const { POST, GET } = await import("../src/app/api/newsletter/subscribers/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "Reader@Example.com", name: "Ada Reader" }),
    }));
    const createdBody = await created.json() as { subscriber?: { id: string; email: string; status: string; source: string }; error?: string };
    expect(created.status, createdBody.error).toBe(201);
    expect(createdBody.subscriber?.email).toBe("reader@example.com");
    expect(createdBody.subscriber?.status).toBe("SUBSCRIBED");
    expect(createdBody.subscriber?.source).toBe("COUNTER");

    const duplicate = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "reader@example.com", name: "Ada Reader" }),
    }));
    const duplicateBody = await duplicate.json() as { created?: boolean; subscriber?: { id: string } };
    expect(duplicate.status).toBe(200);
    expect(duplicateBody.created).toBe(false);
    expect(duplicateBody.subscriber?.id).toBe(createdBody.subscriber?.id);

    const listed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram&status=SUBSCRIBED&q=ada", {
      headers: headers(),
    }));
    const listedBody = await listed.json() as { subscribers: Array<{ email: string; status: string }> };
    expect(listed.status).toBe(200);
    expect(listedBody.subscribers.some((row) => row.email === "reader@example.com")).toBe(true);
    expect(listedBody.subscribers.every((row) => row.status === "SUBSCRIBED")).toBe(true);
  });

  it("keeps subscribed and unsubscribed filters accurate before and after a status change", async () => {
    await restoreDevOwner();
    const { POST, GET } = await import("../src/app/api/newsletter/subscribers/route");
    const first = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "keep@example.com", name: "Keep Reader" }),
    }));
    const second = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "leave@example.com", name: "Leave Reader" }),
    }));
    const leave = (await second.json() as { subscriber: { id: string } }).subscriber;
    expect(first.status).toBe(201);

    const { PATCH } = await import("../src/app/api/newsletter/subscribers/[id]/route");
    const updated = await PATCH(new Request(`http://127.0.0.1:43123/api/newsletter/subscribers/${leave.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ status: "UNSUBSCRIBED" }),
    }), { params: Promise.resolve({ id: leave.id }) });
    expect(updated.status).toBe(200);

    const subscribed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram&status=SUBSCRIBED", { headers: headers() }));
    const subscribedBody = await subscribed.json() as { subscribers: Array<{ email: string; status: string }> };
    expect(subscribedBody.subscribers.some((row) => row.email === "keep@example.com")).toBe(true);
    expect(subscribedBody.subscribers.some((row) => row.email === "leave@example.com")).toBe(false);
    expect(subscribedBody.subscribers.every((row) => row.status === "SUBSCRIBED")).toBe(true);

    const unsubscribed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram&status=unsubscribed", { headers: headers() }));
    const unsubscribedBody = await unsubscribed.json() as { subscribers: Array<{ email: string; status: string }> };
    expect(unsubscribedBody.subscribers.some((row) => row.email === "leave@example.com")).toBe(true);
    expect(unsubscribedBody.subscribers.every((row) => row.status === "UNSUBSCRIBED")).toBe(true);

    const again = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram&status=SUBSCRIBED", { headers: headers() }));
    const againBody = await again.json() as { subscribers: Array<{ email: string }> };
    expect(againBody.subscribers.some((row) => row.email === "leave@example.com")).toBe(false);
  });

  it("accepts a storefront signup and honors a one-click unsubscribe token", async () => {
    await restoreDevOwner();
    const { POST } = await import("../src/app/api/public/[storeSlug]/newsletter/subscribe/route");
    const bad = await POST(new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(bad.status).toBe(400);

    const joined = await POST(new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "storefront@example.com", name: "Storefront Reader" }),
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(joined.status).toBe(201);

    const row = await sqlOne<{ unsubscribe_token: string; status: string; source: string }>(
      `select unsubscribe_token, status, source from newsletter_subscribers where email = 'storefront@example.com'`,
    );
    expect(row?.source).toBe("STOREFRONT");
    expect(row?.status).toBe("SUBSCRIBED");

    const { GET, POST: unsubPost } = await import("../src/app/api/public/[storeSlug]/newsletter/unsubscribe/route");
    const page = await GET(new Request(`http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/unsubscribe?token=${row!.unsubscribe_token}`), {
      params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }),
    });
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain("You're unsubscribed from The Printed Page's newsletter.");
    const after = await sqlOne<{ status: string; unsubscribed_at: string | null }>(
      `select status, unsubscribed_at from newsletter_subscribers where email = 'storefront@example.com'`,
    );
    expect(after?.status).toBe("UNSUBSCRIBED");
    expect(after?.unsubscribed_at).toBeTruthy();

    const again = await unsubPost(new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/unsubscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: row!.unsubscribe_token }),
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(again.status).toBe(200);

    const blocked = await POST(new Request("http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "storefront@example.com" }),
    }), { params: Promise.resolve({ storeSlug: "the-printed-page-ingram" }) });
    expect(blocked.status).toBe(409);
  });

  it("saves a draft, blocks a send with no readers, and records a local send", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(`delete from newsletter_campaign_recipients where store_id = $1`, [flagship!.id]);
    await sql(`delete from newsletter_campaigns where store_id = $1`, [flagship!.id]);
    await sql(`delete from newsletter_subscribers where store_id = $1`, [flagship!.id]);

    const { POST } = await import("../src/app/api/newsletter/campaigns/route");
    const draft = await POST(new Request("http://127.0.0.1:43123/api/newsletter/campaigns?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        subject: "Saturday story hour",
        body_markdown: "Join us for picture books and cocoa.",
        featured_events: [{ title: "Story hour", date_text: "Saturday 10am", note: "All ages" }],
      }),
    }));
    const draftBody = await draft.json() as { campaign?: { id: string; status: string }; error?: string };
    expect(draft.status, draftBody.error).toBe(201);
    expect(draftBody.campaign?.status).toBe("DRAFT");

    const { POST: send } = await import("../src/app/api/newsletter/campaigns/[id]/send/route");
    const empty = await send(new Request(`http://127.0.0.1:43123/api/newsletter/campaigns/${draftBody.campaign!.id}/send?store=the-printed-page-ingram`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    }), { params: Promise.resolve({ id: draftBody.campaign!.id }) });
    const emptyBody = await empty.json() as { error?: string };
    expect(empty.status).toBe(400);
    expect(emptyBody.error).toMatch(/opted in/);

    const { POST: add } = await import("../src/app/api/newsletter/subscribers/route");
    await add(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "send-me@example.com", name: "Send Reader" }),
    }));
    const sent = await send(new Request(`http://127.0.0.1:43123/api/newsletter/campaigns/${draftBody.campaign!.id}/send?store=the-printed-page-ingram`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    }), { params: Promise.resolve({ id: draftBody.campaign!.id }) });
    const sentBody = await sent.json() as { campaign?: { status: string; delivery_mode: string; recipient_count: number; delivery_note: string } };
    expect(sent.status).toBe(200);
    expect(sentBody.campaign?.status).toBe("SENT");
    expect(sentBody.campaign?.delivery_mode).toBe("LOCAL_LOG");
    expect(sentBody.campaign?.recipient_count).toBe(1);
    expect(sentBody.campaign?.delivery_note).toMatch(/No outside email went out/);
  });

  it("puts the store address and unsubscribe link in the rendered preview", async () => {
    const html = renderNewsletterPreviewHtml({
      storeName: "The Printed Page",
      address: "610 Highway 39, Unit B, Ingram, TX 78025",
      primary: "#173B2D",
      accent: "#C59B27",
      surface: "#F6F2E8",
      ink: "#18221D",
      subject: "New arrivals",
      body: "A quiet stack of winter reads.",
      books: [{ id: "book-1", title: "Winter Garden", author: "Local Author", price_cents: 1899 }],
      events: [{ title: "Story hour", date_text: "Saturday 10am", note: "All ages" }],
      unsubscribeUrl: "http://127.0.0.1:43123/api/public/the-printed-page-ingram/newsletter/unsubscribe?token=abc",
    });
    expect(html).toContain("610 Highway 39, Unit B, Ingram, TX 78025");
    expect(html).toContain("Unsubscribe");
    expect(html).toContain("/newsletter/unsubscribe?token=abc");
    expect(html).toContain("Winter Garden");
    expect(html).toContain("Story hour");
  });

  it("exports only subscribed readers and escapes spreadsheet formulas", async () => {
    await restoreDevOwner();
    const { POST } = await import("../src/app/api/newsletter/subscribers/route");
    await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "csv-keep@example.com", name: "=CMD()" }),
    }));
    const gone = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "csv-gone@example.com", name: "Gone" }),
    }));
    const goneId = (await gone.json() as { subscriber: { id: string } }).subscriber.id;
    const { PATCH } = await import("../src/app/api/newsletter/subscribers/[id]/route");
    await PATCH(new Request(`http://127.0.0.1:43123/api/newsletter/subscribers/${goneId}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ status: "UNSUBSCRIBED" }),
    }), { params: Promise.resolve({ id: goneId }) });

    const { GET } = await import("../src/app/api/newsletter/subscribers/export/route");
    const exported = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers/export?store=the-printed-page-ingram", {
      headers: headers(),
    }));
    const csv = await exported.text();
    expect(exported.status).toBe(200);
    expect(csv).toContain("csv-keep@example.com");
    expect(csv).not.toContain("csv-gone@example.com");
    expect(csv).toContain("'=CMD()");
    expect(exportedCellsAreSafe(csv)).toBe(true);
  });

  it("lets a clerk add a counter reader and blocks send and CSV export", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const { POST: save } = await import("../src/app/api/newsletter/campaigns/route");
    const draft = await save(new Request("http://127.0.0.1:43123/api/newsletter/campaigns?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ subject: "Clerk draft", body_markdown: "A note from the counter." }),
    }));
    const draftId = (await draft.json() as { campaign: { id: string } }).campaign.id;

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship!.id]);
    const { POST, GET } = await import("../src/app/api/newsletter/subscribers/route");
    const added = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "clerk-add@example.com", name: "Counter Guest" }),
    }));
    expect(added.status).toBe(201);
    const listed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", { headers: headers() }));
    expect(listed.status).toBe(200);

    const { POST: send } = await import("../src/app/api/newsletter/campaigns/[id]/send/route");
    const blockedSend = await send(new Request(`http://127.0.0.1:43123/api/newsletter/campaigns/${draftId}/send?store=the-printed-page-ingram`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    }), { params: Promise.resolve({ id: draftId }) });
    expect(blockedSend.status).toBe(403);

    const { GET: exportCsv } = await import("../src/app/api/newsletter/subscribers/export/route");
    const blockedExport = await exportCsv(new Request("http://127.0.0.1:43123/api/newsletter/subscribers/export?store=the-printed-page-ingram", {
      headers: headers(),
    }));
    expect(blockedExport.status).toBe(403);

    const clerkDraft = await save(new Request("http://127.0.0.1:43123/api/newsletter/campaigns?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ subject: "Nope", body_markdown: "Clerk cannot save." }),
    }));
    expect(clerkDraft.status).toBe(403);
  });

  it("keeps subscribers inside the store and FORCE RLS on the new tables", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const otherId = randomUUID();
    await sql(
      `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
       values ($1,$2,'Other Shop','Other Shop','100 Main Street',825,'America/Chicago', false, 'Other Shop')`,
      [otherId, `other-news-${otherId.slice(0, 8)}`],
    );
    await sql(`insert into store_settings (store_id) values ($1)`, [otherId]);
    await sql(
      `insert into newsletter_subscribers (store_id, email, name, status, source, unsubscribe_token, subscribed_at)
       values ($1, 'other-store@example.com', 'Other', 'SUBSCRIBED', 'IMPORT', $2, now())`,
      [otherId, `token-${otherId}`],
    );

    const { GET } = await import("../src/app/api/newsletter/subscribers/route");
    const listed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", { headers: headers() }));
    const listedBody = await listed.json() as { subscribers: Array<{ email: string }> };
    expect(listedBody.subscribers.some((row) => row.email === "other-store@example.com")).toBe(false);

    const forced = await sql<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('newsletter_subscribers', 'newsletter_campaigns', 'newsletter_campaign_recipients')`,
    );
    expect(forced).toHaveLength(3);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const visible = await runWithTenant({ userSub: "user:dev", storeId: flagship!.id, role: "OWNER" }, async () => {
      await sql(`set role cypressbound_app`);
      try {
        return await sql<{ email: string }>(`select email from newsletter_subscribers where email = 'other-store@example.com'`);
      } finally {
        await sql(`reset role`).catch(() => undefined);
      }
    });
    expect(visible).toEqual([]);
  });

  it("requires CSRF, uses csrfFetch, avoids looping effects, and keeps the copy plain", async () => {
    const blocked = await mutationGuard(new Request("http://127.0.0.1:43123/api/newsletter/subscribers", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123" },
      body: JSON.stringify({ email: "x@example.com" }),
    }));
    expect(blocked?.status).toBe(403);

    const screen = await readFile(path.join(SRC, "components/newsletter/NewsletterScreen.tsx"), "utf8");
    const app = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(screen).toContain("csrfFetch");
    expect(screen).toContain("Save Draft");
    expect(screen).toContain("Send Newsletter");
    expect(screen).toContain("Export Subscribed CSV");
    expect(screen).toContain("Live preview");
    expect(screen).toContain("Unsubscribe");
    expect(app).toContain("Newsletter");
    expect(screen).not.toMatch(/fetch\s*\(/);

    const effects = [...screen.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\)/g)];
    expect(effects.length).toBeGreaterThan(0);
    for (const effect of effects) {
      const body = effect[1];
      const deps = effect[2];
      expect(body).not.toMatch(/set(Filter|Search|Subject|Body|Tab)\(/);
      expect(deps).not.toContain("subscribers");
      expect(deps).not.toContain("campaigns");
    }

    const files = [
      path.join(SRC, "components/newsletter/NewsletterScreen.tsx"),
      ...await walk(path.join(SRC, "components")),
    ];
    const banned = ["idempotent", "formula-safe", "WCAG", "HID rapid-scan", "DRAFT PO", "CSV FIRST", "vercel.app"];
    const hits: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      for (const phrase of banned) {
        if (text.includes(phrase)) hits.push(`${path.relative(SRC, file)}: ${phrase}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("syncs opted-in customers and never brings back someone who left", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(
      `insert into customers (store_id, display_name, email_normalized, email_opt_in, marketing_opt_in)
       values ($1, 'Opted In', 'opted-in@example.com', true, true)`,
      [flagship!.id],
    );
    await sql(
      `insert into customers (store_id, display_name, email_normalized, email_opt_in, marketing_opt_in)
       values ($1, 'Left List', 'left-list@example.com', true, true)`,
      [flagship!.id],
    );
    await sql(
      `insert into newsletter_subscribers (store_id, email, name, status, source, unsubscribe_token, unsubscribed_at)
       values ($1, 'left-list@example.com', 'Left List', 'UNSUBSCRIBED', 'COUNTER', $2, now())`,
      [flagship!.id, `left-${randomUUID()}`],
    );
    const { POST, GET } = await import("../src/app/api/newsletter/subscribers/route");
    const synced = await POST(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "sync" }),
    }));
    expect(synced.status).toBe(200);
    const listed = await GET(new Request("http://127.0.0.1:43123/api/newsletter/subscribers?store=the-printed-page-ingram&status=SUBSCRIBED", { headers: headers() }));
    const body = await listed.json() as { subscribers: Array<{ email: string }> };
    expect(body.subscribers.some((row) => row.email === "opted-in@example.com")).toBe(true);
    expect(body.subscribers.some((row) => row.email === "left-list@example.com")).toBe(false);
  });
});
