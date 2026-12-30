// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export const PUBLIC_IP_LIMIT = 40;
export const PUBLIC_STORE_LIMIT = 200;
export const PUBLIC_WINDOW_MS = 60_000;

export function resetPublicRateLimits(): void {
  buckets.clear();
}

export async function resetPersistedRateLimits(): Promise<void> {
  buckets.clear();
  await sql(`delete from public_rate_limits`);
}

export function takeRateLimit(key: string, limit: number, now = Date.now(), windowMs = PUBLIC_WINDOW_MS): boolean {
  const current = buckets.get(key) ?? { hits: [] };
  current.hits = current.hits.filter((stamp) => now - stamp < windowMs);
  if (current.hits.length >= limit) {
    buckets.set(key, current);
    return false;
  }
  current.hits.push(now);
  buckets.set(key, current);
  return true;
}

export async function takePersistedRateLimit(key: string, limit: number, now = Date.now(), windowMs = PUBLIC_WINDOW_MS): Promise<boolean> {
  const started = new Date(now).toISOString();
  const cutoff = new Date(now - windowMs).toISOString();
  const row = await sqlOne<{ hit_count: number }>(
    `insert into public_rate_limits (bucket_key, hit_count, window_started_at)
     values ($1, 1, $2::timestamptz)
     on conflict (bucket_key) do update set
       hit_count = case
         when public_rate_limits.window_started_at <= $3::timestamptz then 1
         else public_rate_limits.hit_count + 1
       end,
       window_started_at = case
         when public_rate_limits.window_started_at <= $3::timestamptz then $2::timestamptz
         else public_rate_limits.window_started_at
       end
     returning hit_count`,
    [key, started, cutoff],
  );
  return Number(row?.hit_count ?? limit + 1) <= limit;
}

function usableIp(value: string | null): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || trimmed.length > 64) return "";
  if (!/^[0-9a-fA-F:.]+$/.test(trimmed)) return "";
  if (!trimmed.includes(".") && !trimmed.includes(":")) return "";
  return trimmed;
}

export function clientIp(request: Request): string {
  if (process.env.TRUST_CLOUDFLARE_EDGE === "true") {
    const cloudflare = usableIp(request.headers.get("cf-connecting-ip"));
    if (cloudflare) return cloudflare;
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((part) => usableIp(part)).filter(Boolean);
    return hops[hops.length - 1] || "unknown";
  }
  if (process.env.TRUST_X_REAL_IP === "true") {
    const realIp = usableIp(request.headers.get("x-real-ip"));
    if (realIp) return realIp;
  }
  return "unknown";
}

export async function rejectIfIpLimited(
  request: Request,
  bucket: string,
  limit: number,
  windowMs = 15 * 60_000,
): Promise<Response | null> {
  const ok = await takePersistedRateLimit(`${bucket}:${clientIp(request)}`, limit, Date.now(), windowMs);
  if (ok) return null;
  return Response.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
}

export async function allowPublicRequest(storeSlug: string, ip: string, now = Date.now()): Promise<boolean> {
  const ipOk = await takePersistedRateLimit(`ip:${storeSlug}:${ip}`, PUBLIC_IP_LIMIT, now);
  const storeOk = await takePersistedRateLimit(`store:${storeSlug}`, PUBLIC_STORE_LIMIT, now);
  return ipOk && storeOk;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
