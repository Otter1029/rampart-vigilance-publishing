// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { requireStaff } from "@/lib/staff";
import { rememberAllowedOrigin, requestOrigin } from "@/lib/chat-engine";
import { sqlOne } from "@/lib/db";
import { BRAND } from "@/lib/brand";
import { embedOrigin } from "@/lib/embed-origin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  await rememberAllowedOrigin(session.store.id, requestOrigin(request));
  const key = await sqlOne<{ key_plain: string | null; key_prefix: string }>(
    `select key_plain, key_prefix from store_public_keys where store_id = $1 and is_active = true and revoked_at is null order by created_at desc limit 1`,
    [session.store.id],
  );
  const localKey = key?.key_plain?.trim() || null;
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
