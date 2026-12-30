// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { publicConfig } from "@/lib/chat-engine";
import { listChannels } from "@/lib/channels";
import { ipHash, normalizeEmail, unsubscribeToken } from "@/lib/customer-auth";
import { embedCorsHeaders, embedPreflight, requirePublicEmbed } from "@/lib/embed-public";
import { embedOrigin } from "@/lib/embed-origin";
import { readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  return embedPreflight(request, storeSlug);
}

export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const [config, channels] = await Promise.all([publicConfig(auth.storeId), listChannels(auth.storeId, true)]);
  return Response.json(
    {
      storeName: config.storeName,
      address: config.address,
      email: config.email,
      accountUrl: `${embedOrigin(request)}/s/${storeSlug}/account`,
      channels: channels.map((channel) => ({ label: channel.label, url: channel.url })),
    },
    { headers: embedCorsHeaders(auth.origin, true) },
  );
}

export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await context.params;
  const auth = await requirePublicEmbed(request, storeSlug);
  if ("error" in auth) return auth.error;
  const body = await readJson(request);
  if (text(body.hp_field)) return Response.json({ error: "widget_unavailable" }, { status: 400, headers: embedCorsHeaders(auth.origin, true) });
  const email = normalizeEmail(text(body.email));
  if (!email.includes("@")) {
    return Response.json({ error: "Enter an email for the newsletter." }, { status: 400, headers: embedCorsHeaders(auth.origin, true) });
  }
  const account = await sqlOne<{ id: string }>(
    `insert into customer_accounts (store_id, email_normalized, newsletter_opt_in)
     values ($1,$2,true)
     on conflict (store_id, email_normalized) do update set newsletter_opt_in = true, updated_at = now()
     returning id`,
    [auth.storeId, email],
  );
  await sql(
    `insert into customer_email_consent_events (store_id, account_id, email_normalized, action, source, ip_hash, unsubscribe_token)
     values ($1,$2,$3,'OPT_IN','website_embed',$4,$5)`,
    [auth.storeId, account?.id ?? null, email, ipHash(request), unsubscribeToken(auth.storeId, email)],
  );
  return Response.json({ ok: true }, { headers: embedCorsHeaders(auth.origin, true) });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
