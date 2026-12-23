// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json } from "@/lib/http";
import { requireStaff } from "@/lib/staff";
import { FLAGSHIP_WIDGET_PUBLIC_KEY, widgetPublicKeyForStore } from "@/lib/milestone2-seed";
import { hashPublicKey } from "@/lib/contact";
import { sqlOne } from "@/lib/db";
import { BRAND } from "@/lib/brand";
import { embedOrigin } from "@/lib/embed-origin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const key = await sqlOne<{ key_hash: string; key_prefix: string }>(
    `select key_hash, key_prefix from store_public_keys where store_id = $1 and is_active = true and revoked_at is null order by created_at desc limit 1`,
    [session.store.id],
  );
  const storeKey = widgetPublicKeyForStore(session.store.id, session.store.is_flagship);
  const localKey = key?.key_hash === hashPublicKey(storeKey) || key?.key_hash === hashPublicKey(FLAGSHIP_WIDGET_PUBLIC_KEY)
    ? (key.key_hash === hashPublicKey(FLAGSHIP_WIDGET_PUBLIC_KEY) ? FLAGSHIP_WIDGET_PUBLIC_KEY : storeKey)
    : null;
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
