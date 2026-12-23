// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { authorizePublicKey, publicKeyFrom, readSession } from "./chat-engine";
import { allowPublicRequest, clientIp } from "./rate-limit";
import { ensureStoreReady } from "./seed";

export function corsHeaders(origin: string | null): HeadersInit {
  return {
    "access-control-allow-origin": origin || "null",
    "access-control-allow-headers": "content-type, x-cypressbound-public-key, x-chat-session",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "cache-control": "private, no-store",
  };
}

export async function requirePublicStore(request: Request, storeSlug: string) {
  const origin = request.headers.get("origin");
  if (!allowPublicRequest(storeSlug, clientIp(request))) {
    return { error: Response.json({ error: "Too many requests." }, { status: 429, headers: { ...corsHeaders(origin), "retry-after": "60" } }) };
  }
  await ensureStoreReady();
  const key = publicKeyFrom(request);
  const row = await authorizePublicKey(storeSlug, key, origin);
  if (!row) return { error: Response.json({ error: "widget_unavailable" }, { status: 404, headers: corsHeaders(origin) }) };
  return { storeId: row.store_id, keyId: row.id, origin };
}

export function requireChatSession(request: Request, storeId: string) {
  const token = request.headers.get("x-chat-session");
  const session = readSession(token);
  if (!session || session.storeId !== storeId) return null;
  return session;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
