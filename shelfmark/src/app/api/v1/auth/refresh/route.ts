// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { rotateRefreshToken } from "@/lib/api-auth";
import { apiFail, apiOk } from "@/lib/api-v1";
import { readJson, text } from "@/lib/http";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  if (!(await takePersistedRateLimit(`api-refresh:${clientIp(request)}`, 30, Date.now(), 60_000))) {
    return apiFail(request, 429, "RATE_LIMITED", "Too many refresh requests. Try again in a minute.");
  }
  const body = await readJson(request);
  const refresh = text(body.refresh_token);
  if (!refresh) return apiFail(request, 401, "REFRESH_INVALID", "The refresh token is missing or no longer valid.");
  const rotated = await rotateRefreshToken(refresh);
  if (!rotated.ok) return apiFail(request, 401, "REFRESH_INVALID", "The refresh token is missing or no longer valid.");
  return apiOk(request, rotated);
}
