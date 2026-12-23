// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { requireStaff } from "@/lib/staff";
import { sqlOne } from "@/lib/db";
import { BRAND } from "@/lib/brand";
import { embedOrigin } from "@/lib/embed-origin";
import { decryptSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const key = await sqlOne<{ key_plain: string | null; key_prefix: string }>(
    `select key_plain, key_prefix from store_public_keys where store_id = $1 and is_active = true and revoked_at is null order by created_at desc limit 1`,
    [session.store.id],
  );
  const owner = session.role === "OWNER" || session.role === "CO_OWNER_MANAGER";
  const localKey = owner ? decryptSecret(key?.key_plain)?.trim() || null : null;
  const origin = embedOrigin(request);
  const snippet = localKey
    ? `<script async src="${origin}/widget/v1/chat.js" data-store-slug="${session.store.slug}" data-public-key="${localKey}"></script>`
    : `Widget key prefix ${key?.key_prefix ?? "none"}. Paste the full public key into the embed tag after rotation.`;
  return json({
    brand: BRAND.displayName,
    storeSlug: session.store.slug,
    publicKey: localKey,
    snippet,
    header: BRAND.publicKeyHeader,
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
