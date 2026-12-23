// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, canApprove } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { encryptSecret } from "@/lib/secrets";
import { safeHttpsUrl } from "@/lib/channels";
import { requireStaff } from "@/lib/staff";
import { assertDraftOnly } from "@/lib/social-share";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const connectors = await sql<{ provider: string; webhook_url: string | null; is_enabled: boolean; draft_only_locked: boolean; has_secret: boolean }>(
    `select provider, webhook_url, is_enabled, draft_only_locked, (secret_encrypted is not null) as has_secret
       from store_social_connectors where store_id = $1 order by provider`,
    [session.store.id],
  );
  return json({ connectors, draft_only_locked: true });
}

export async function PATCH(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (!canApprove(session.role)) return json({ error: "Only an owner or manager can change social connectors." }, 403);
  const body = await readJson(request);
  if (body.draft_only_locked === false) {
    return json({ error: "Social connectors stay draft-only. Unapproved auto-posting is locked off." }, 400);
  }
  assertDraftOnly(true);
  const provider = text(body.provider).toUpperCase();
  if (provider !== "BUFFER" && provider !== "WEBHOOK") return json({ error: "Choose Buffer or a webhook draft slot." }, 400);
  const webhook = text(body.webhook_url);
  const safeWebhook = webhook ? safeHttpsUrl(webhook) : null;
  if (webhook && !safeWebhook) return json({ error: "Webhook URLs must be https://." }, 400);
  const secret = text(body.secret);
  const existing = await sqlOne<{ id: string }>(
    `select id from store_social_connectors where store_id = $1 and provider = $2`,
    [session.store.id, provider],
  );
  if (existing) {
    await sql(
      `update store_social_connectors
          set webhook_url = coalesce($3, webhook_url),
              secret_encrypted = case when $4 = '' then secret_encrypted else $4 end,
              is_enabled = $5,
              draft_only_locked = true,
              updated_at = now()
        where store_id = $1 and id = $2`,
      [session.store.id, existing.id, safeWebhook, secret ? encryptSecret(secret) : "", body.is_enabled === true],
    );
  } else {
    await sql(
      `insert into store_social_connectors (store_id, provider, secret_encrypted, webhook_url, draft_only_locked, is_enabled)
       values ($1,$2,$3,$4,true,$5)`,
      [session.store.id, provider, secret ? encryptSecret(secret) : null, safeWebhook, body.is_enabled === true],
    );
  }
  return json({ ok: true, draft_only_locked: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
