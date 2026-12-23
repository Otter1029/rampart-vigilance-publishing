// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { corsOriginAllowed } from "./api-cors";
import { verifiedStaffBearer } from "./jwt-csrf";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function firstHeader(request: Request, name: string): string {
  return request.headers.get(name)?.split(",")[0]?.trim() ?? "";
}

export function trustForwardedHost(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env.TRUST_PROXY ?? env.CYPRESSBOUND_TRUST_PROXY ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function requestSelfOrigin(request: Request): string | null {
  const url = new URL(request.url);
  const forwardedHost = firstHeader(request, "x-forwarded-host");
  const hostHeader = firstHeader(request, "host") || url.host;
  const host = trustForwardedHost() && forwardedHost ? forwardedHost : hostHeader;
  const forwardedProto = firstHeader(request, "x-forwarded-proto");
  const proto = trustForwardedHost() && forwardedProto ? forwardedProto : url.protocol.replace(":", "");
  if (!host || !proto) return null;
  return `${proto}://${host}`;
}

function configuredAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function originAllowed(request: Request, origin: string): boolean {
  if (!origin || origin === "null") return false;
  const self = requestSelfOrigin(request);
  if (self && origin === self) return true;
  if (configuredAllowedOrigins().includes(origin)) return true;
  return corsOriginAllowed(origin);
}

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return "";
  return header.slice(7).trim();
}

export async function verifiedBearer(request: Request): Promise<boolean> {
  const token = bearerToken(request);
  if (!token) return false;
  return verifiedStaffBearer(token);
}

export async function requireSameOrigin(request: Request): Promise<boolean> {
  if (await verifiedBearer(request)) return true;
  const origin = request.headers.get("origin")?.trim() ?? "";
  if (origin) return originAllowed(request, origin);
  const site = request.headers.get("sec-fetch-site")?.trim().toLowerCase() ?? "";
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    const self = requestSelfOrigin(request);
    return Boolean(self && new URL(referer).origin === self);
  } catch {
    return false;
  }
}

function jsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "application/json";
}

export function isPublicApi(pathname: string): boolean {
  return pathname.startsWith("/api/public/")
    || pathname.startsWith("/api/webhooks/")
    || pathname.startsWith("/api/v1/webhooks/");
}

export async function mutationGuard(request: Request): Promise<Response | null> {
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
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, { status: 403 });
  }
  return null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
