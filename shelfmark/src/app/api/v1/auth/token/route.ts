// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { issueTokenPair } from "@/lib/api-auth";
import { apiFail, apiOk } from "@/lib/api-v1";
import { readJson, text } from "@/lib/http";
import { ensureStoreReady } from "@/lib/seed";
import { resolveRequestIdentity } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  const body = await readJson(request);
  const grant = text(body.grant_type) || "session";
  if (grant !== "session" && grant !== "authorization_code") {
    return apiFail(request, 400, "VALIDATION_FAILED", "Sign in with your CypressBound store account.");
  }
  const identity = await resolveRequestIdentity(request);
  if (identity instanceof Response) return apiFail(request, 401, "UNAUTHENTICATED", "Sign in with your CypressBound store account.");
  if (identity.stage === "preview") {
    return apiFail(request, 403, "PREVIEW_READ_ONLY", "Preview is read-only.");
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
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
