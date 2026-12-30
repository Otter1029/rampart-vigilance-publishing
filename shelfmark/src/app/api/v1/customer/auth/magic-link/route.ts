// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { createMagicLink, devLinksEnabled, normalizeEmail } from "@/lib/customer-auth";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";
import { runWithTenant } from "@/lib/tenant-context";
import { staffLinkOrigin } from "@/lib/staff-origin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  if (!(await takePersistedRateLimit(`customer-magic:${clientIp(request)}`, 8))) {
    return Response.json({ error: "Too many sign-in attempts. Try again in a minute." }, { status: 429 });
  }
  const body = await readJson(request);
  const email = normalizeEmail(text(body.email));
  const slug = text(body.store_slug);
  if (!slug) return Response.json({ error: "Choose the store for this sign-in link." }, { status: 400 });
  if (!email.includes("@")) return Response.json({ error: "Enter the email for this store account." }, { status: 400 });
  const store = await sqlOne<{ id: string; display_name: string }>(
    `select id, display_name from app_private.open_store_by_slug($1)`,
    [slug],
  );
  if (!store) return Response.json({ error: "That store was not found." }, { status: 404 });
  const started = await runWithTenant({ userSub: "", storeId: store.id, role: null }, async () => {
    const account = await sqlOne<{ id: string }>(
      `insert into customer_accounts (store_id, email_normalized)
       values ($1,$2)
       on conflict (store_id, email_normalized) do update set updated_at = now()
       returning id`,
      [store.id, email],
    );
    if (!account) return null;
    return createMagicLink(store.id, account.id);
  });
  if (!started) return Response.json({ error: "Could not start sign-in." }, { status: 500 });
  const token = started;
  const link = `${staffLinkOrigin()}/s/${encodeURIComponent(slug)}/account?token=${encodeURIComponent(token)}`;
  const resend = process.env.RESEND_API_KEY?.trim() ?? "";
  const emailDelivery = Boolean(resend);
  if (resend) {
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${resend}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.STAFF_MAIL_FROM?.trim() || "CypressBound <noreply@cypressbound.com>",
        to: [email],
        subject: `Sign in to ${store.display_name}`,
        text: `Use this link to open your ${store.display_name} account.\n\n${link}\n\nThis link works once and then expires.`,
      }),
    });
    if (!sent.ok) {
      return Response.json({ error: "Could not send the sign-in email. Try again." }, { status: 502 });
    }
  }
  const preview = devLinksEnabled()
    ? `${new URL(request.url).origin}/s/${slug}/account?token=${encodeURIComponent(token)}`
    : undefined;
  return Response.json({
    ok: true,
    emailDelivery,
    expires_in: 900,
    ...(emailDelivery ? {} : { message: "Email sign-in links activate once store email is configured." }),
    ...(preview ? { devPreviewUrl: preview } : {}),
  });
}
