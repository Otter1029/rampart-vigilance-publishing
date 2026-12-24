// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { issueTokenPair } from "@/lib/api-auth";
import { apiFail, apiOk } from "@/lib/api-v1";
import { readJson, text } from "@/lib/http";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";
import { resolveRequestIdentity, staffAccessAllowed } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  if (!(await takePersistedRateLimit(`api-token:${clientIp(request)}`, 20, Date.now(), 60_000))) {
    return apiFail(request, 429, "RATE_LIMITED", "Too many token requests. Try again in a minute.");
  }
  const body = await readJson(request);
  const grant = text(body.grant_type) || "session";
  if (grant === "authorization_code") {
    return apiFail(request, 400, "VALIDATION_FAILED", "Authorization codes are not accepted. Sign in with your CypressBound store account.");
  }
  if (grant !== "session") {
    return apiFail(request, 400, "VALIDATION_FAILED", "Sign in with your CypressBound store account.");
  }
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with your CypressBound store account.");
  if (identity.stage === "preview") {
    return apiFail(request, 403, "PREVIEW_READ_ONLY", "Preview is read-only.");
  }
  if (!(await staffAccessAllowed(identity.sub))) {
    return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with your CypressBound store account.");
  }
  const device = body.device && typeof body.device === "object" ? (body.device as Record<string, unknown>) : {};
  const platform = text(device.platform);
  const pair = await issueTokenPair({
    userSub: identity.sub,
    deviceId: text(device.device_id) || null,
    platform: platform === "ios" || platform === "android" || platform === "web" ? platform : "web",
    appVersion: text(device.app_version) || null,
    stage: identity.stage,
  });
  return apiOk(request, {
    access_token: pair.access_token,
    token_type: pair.token_type,
    expires_in: pair.expires_in,
    refresh_token: pair.refresh_token,
    refresh_expires_in: pair.refresh_expires_in,
  });
}
