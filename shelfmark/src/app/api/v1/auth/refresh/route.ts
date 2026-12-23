// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { rotateRefreshToken } from "@/lib/api-auth";
import { apiFail, apiOk } from "@/lib/api-v1";
import { readJson, text } from "@/lib/http";
import { ensureStoreReady } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  const body = await readJson(request);
  const refresh = text(body.refresh_token);
  if (!refresh) return apiFail(request, 401, "REFRESH_INVALID", "The refresh token is missing or no longer valid.");
  const rotated = await rotateRefreshToken(refresh);
  if (!rotated.ok) return apiFail(request, 401, "REFRESH_INVALID", "The refresh token is missing or no longer valid.");
  return apiOk(request, rotated);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
