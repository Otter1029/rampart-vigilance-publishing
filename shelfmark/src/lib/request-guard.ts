// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { corsOriginAllowed } from "./api-cors";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function requireSameOrigin(request: Request): boolean {
  if (request.headers.get("authorization")?.toLowerCase().startsWith("bearer ")) return true;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("host");
  if (!host) return false;
  const expected = [`https://${host}`, `http://${host}`];
  if (origin) return expected.includes(origin) || corsOriginAllowed(origin);
  if (referer) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function jsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "application/json";
}

export function isPublicApi(pathname: string): boolean {
  return pathname.startsWith("/api/public/") || pathname.startsWith("/api/webhooks/");
}

export function mutationGuard(request: Request): Response | null {
  if (!MUTATING.has(request.method.toUpperCase())) return null;
  const url = new URL(request.url);
  if (isPublicApi(url.pathname)) return null;
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const avatar = url.pathname.includes("/avatar") || url.pathname.includes("/branding/logo");
  if (type === "text/plain") {
    return Response.json({ error: "Send application/json.", code: "UNSUPPORTED_MEDIA_TYPE" }, { status: 415 });
  }
  if (!avatar && type && type !== "application/json" && type !== "application/x-www-form-urlencoded") {
    return Response.json({ error: "Send application/json.", code: "UNSUPPORTED_MEDIA_TYPE" }, { status: 415 });
  }
  if (!avatar && !jsonContentType(request) && type !== "application/x-www-form-urlencoded" && request.method !== "DELETE") {
    if (!type) {
      return Response.json({ error: "Send application/json.", code: "UNSUPPORTED_MEDIA_TYPE" }, { status: 415 });
    }
  }
  if (!requireSameOrigin(request)) {
    return Response.json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, { status: 403 });
  }
  return null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
