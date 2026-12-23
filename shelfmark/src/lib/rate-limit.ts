// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export const PUBLIC_IP_LIMIT = 40;
export const PUBLIC_STORE_LIMIT = 200;
export const PUBLIC_WINDOW_MS = 60_000;

export function resetPublicRateLimits(): void {
  buckets.clear();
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

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "local";
}

export function allowPublicRequest(storeSlug: string, ip: string, now = Date.now()): boolean {
  const ipOk = takeRateLimit(`ip:${storeSlug}:${ip}`, PUBLIC_IP_LIMIT, now);
  const storeOk = takeRateLimit(`store:${storeSlug}`, PUBLIC_STORE_LIMIT, now);
  return ipOk && storeOk;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
