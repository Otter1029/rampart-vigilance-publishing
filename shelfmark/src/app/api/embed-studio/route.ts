// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { withStaff } from "@/lib/staff";
import { sqlOne } from "@/lib/db";
import { json } from "@/lib/http";
import { embedOrigin } from "@/lib/embed-origin";
import { decryptSecret } from "@/lib/secrets";
import { embedSnippet, platformHint } from "@/lib/embed-snippets";
import { seedMilestone2 } from "@/lib/milestone2-seed";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withStaff(request, async (session) => {
    const key = await sqlOne<{ key_plain: string | null; key_prefix: string; allowed_origins: string[] }>(
      `select key_plain, key_prefix, allowed_origins from store_public_keys
        where store_id = $1 and is_active = true and revoked_at is null
        order by created_at desc limit 1`,
      [session.store.id],
    );
    const owner = session.role === "OWNER" || session.role === "CO_OWNER_MANAGER";
    let localKey = owner ? decryptSecret(key?.key_plain)?.trim() || null : null;
    if (owner && !localKey) {
      localKey = (await seedMilestone2(session.store.id).catch(() => "")) || null;
    }
    const origin = embedOrigin(request);
    const snippets = localKey
      ? {
          search: embedSnippet(origin, session.store.slug, localKey, "search"),
          fundraiser: embedSnippet(origin, session.store.slug, localKey, "fundraiser"),
          portal: embedSnippet(origin, session.store.slug, localKey, "portal"),
        }
      : null;
    return json({
      storeSlug: session.store.slug,
      role: session.role,
      publicKey: localKey,
      origin,
      snippets,
      platforms: {
        wix: platformHint("wix"),
        squarespace: platformHint("squarespace"),
        wordpress: platformHint("wordpress"),
        html: platformHint("html"),
      },
      allowed_origins: session.role === "OWNER" ? key?.allowed_origins ?? [] : undefined,
      header: "x-cypressbound-public-key",
    });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
