// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson, text } from "@/lib/http";
import { encryptSecret } from "@/lib/secrets";
import { safeHttpsUrl } from "@/lib/channels";
import { withStaff } from "@/lib/staff";
import { assertDraftOnly } from "@/lib/social-share";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const connectors = await sql<{ provider: string; webhook_url: string | null; is_enabled: boolean; draft_only_locked: boolean; has_secret: boolean }>(
      `select provider, webhook_url, is_enabled, draft_only_locked, (secret_encrypted is not null) as has_secret
         from store_social_connectors where store_id = $1 order by provider`,
      [session.store.id],
    );
    return json({ connectors, draft_only_locked: true });
  });
}

export async function PATCH(request: Request) {
    return withStaff(request, async (session) => {
    const blocked = assertWritable(session);
    if (blocked) return blocked;
    if (session.role !== "OWNER") return json({ error: "Only an owner can change social connectors." }, 403);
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
    const existing = await sqlOne<{ id: string; is_enabled: boolean }>(
      `select id, is_enabled from store_social_connectors where store_id = $1 and provider = $2`,
      [session.store.id, provider],
    );
    const enabled = body.is_enabled === true ? true : body.is_enabled === false ? false : (existing?.is_enabled ?? false);
    if (existing) {
      await sql(
        `update store_social_connectors
            set webhook_url = coalesce($3, webhook_url),
                secret_encrypted = case when $4 = '' then secret_encrypted else $4 end,
                is_enabled = $5,
                draft_only_locked = true,
                updated_at = now()
          where store_id = $1 and id = $2`,
        [session.store.id, existing.id, safeWebhook, secret ? encryptSecret(secret) : "", enabled],
      );
    } else {
      await sql(
        `insert into store_social_connectors (store_id, provider, secret_encrypted, webhook_url, draft_only_locked, is_enabled)
         values ($1,$2,$3,$4,true,$5)`,
        [session.store.id, provider, secret ? encryptSecret(secret) : null, safeWebhook, enabled],
      );
    }
    return json({ ok: true, draft_only_locked: true });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
