// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { createMagicLink, devLinksEnabled, normalizeEmail } from "@/lib/customer-auth";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  if (!(await takePersistedRateLimit(`customer-magic:${clientIp(request)}`, 8))) {
    return Response.json({ error: "Too many sign-in attempts. Try again in a minute." }, { status: 429 });
  }
  const body = await readJson(request);
  const email = normalizeEmail(text(body.email));
  const slug = text(body.store_slug) || "the-printed-page-ingram";
  if (!email.includes("@")) return Response.json({ error: "Enter the email for this store account." }, { status: 400 });
  const store = await sqlOne<{ id: string }>(`select id from stores where slug = $1`, [slug]);
  if (!store) return Response.json({ error: "That store was not found." }, { status: 404 });
  const account = await sqlOne<{ id: string }>(
    `insert into customer_accounts (store_id, email_normalized)
     values ($1,$2)
     on conflict (store_id, email_normalized) do update set updated_at = now()
     returning id`,
    [store.id, email],
  );
  if (!account) return Response.json({ error: "Could not start sign-in." }, { status: 500 });
  const token = await createMagicLink(store.id, account.id);
  const preview = devLinksEnabled()
    ? `${new URL(request.url).origin}/s/${slug}/account?token=${encodeURIComponent(token)}`
    : undefined;
  return Response.json({ ok: true, expires_in: 900, ...(preview ? { devPreviewUrl: preview } : {}) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
