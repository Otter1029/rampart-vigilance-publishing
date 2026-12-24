// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { authorizePublicKey, requestOrigin, widgetOriginAllowed } from "./chat-engine";
import { BRAND } from "./brand";
import { sqlOne } from "./db";
import { embedOrigin } from "./embed-origin";
import { allowPublicRequest, clientIp } from "./rate-limit";
import { ensureStoreReady } from "./seed";

export const EMBED_ORIGIN_HEADER = "x-cypressbound-embed-origin";

export function headerPublicKey(request: Request): string {
  return request.headers.get(BRAND.publicKeyHeader)?.trim() || "";
}

function parseOrigin(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/** Trust the browser Origin or Referer. Same-origin widget GETs may omit both. */
export function embedRequestOrigin(request: Request): string | null {
  const fromRequest = requestOrigin(request);
  const page = request.headers.get(EMBED_ORIGIN_HEADER)?.trim() ?? "";
  if (fromRequest) {
    if (!page) return fromRequest;
    const claimed = parseOrigin(page);
    if (!claimed || claimed !== fromRequest) return null;
    return fromRequest;
  }
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return null;
  const selfOrigin = embedOrigin(request);
  const claimed = page ? parseOrigin(page) : null;
  if (claimed && (claimed === selfOrigin || widgetOriginAllowed(claimed, []))) return claimed;
  if (site === "same-origin") return selfOrigin;
  return null;
}

export function embedCorsHeaders(origin: string | null, allowed: boolean): HeadersInit {
  if (!origin || !allowed) {
    return { "cache-control": "private, no-store", vary: "Origin" };
  }
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": `content-type, ${BRAND.publicKeyHeader}, ${EMBED_ORIGIN_HEADER}, x-cypressbound-csrf`,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "cache-control": "private, no-store",
    vary: "Origin",
  };
}

export async function originAllowedForStore(storeSlug: string, origin: string | null): Promise<boolean> {
  if (!origin) return false;
  await ensureStoreReady();
  const row = await sqlOne<{ allowed_origins: string[] }>(
    `select k.allowed_origins
       from store_public_keys k
       join stores s on s.id = k.store_id
      where s.slug = $1 and k.is_active = true and k.revoked_at is null
      order by k.created_at desc limit 1`,
    [storeSlug],
  );
  return Boolean(row && widgetOriginAllowed(origin, row.allowed_origins));
}

export async function embedPreflight(request: Request, storeSlug: string): Promise<Response> {
  const origin = request.headers.get("origin");
  const allowed = await originAllowedForStore(storeSlug, origin);
  return new Response(null, { status: allowed ? 204 : 403, headers: embedCorsHeaders(origin, allowed) });
}

export async function requirePublicEmbed(request: Request, storeSlug: string) {
  const headerOrigin = request.headers.get("origin");
  const origin = embedRequestOrigin(request);
  const corsOrigin = headerOrigin && headerOrigin !== "null" ? headerOrigin : origin;
  if (new URL(request.url).searchParams.get("key")) {
    return { error: Response.json({ error: "Send the public key in the request header." }, { status: 401, headers: embedCorsHeaders(corsOrigin, false) }) };
  }
  if (!(await allowPublicRequest(storeSlug, clientIp(request)))) {
    return { error: Response.json({ error: "Too many requests." }, { status: 429, headers: { ...embedCorsHeaders(corsOrigin, false), "retry-after": "60" } }) };
  }
  await ensureStoreReady();
  const key = headerPublicKey(request);
  const row = await authorizePublicKey(storeSlug, key, origin);
  if (!row) {
    return { error: Response.json({ error: "widget_unavailable" }, { status: 404, headers: embedCorsHeaders(corsOrigin, false) }) };
  }
  return { storeId: row.store_id, keyId: row.id, origin: corsOrigin, allowed: true as const };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
