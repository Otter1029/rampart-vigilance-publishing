// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { corsOriginAllowed } from "./api-cors";
import { csrfHeaderOk } from "./csrf-fetch";
import { verifiedStaffBearer } from "./jwt-csrf";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function firstHeader(request: Request, name: string): string {
  return request.headers.get(name)?.split(",")[0]?.trim() ?? "";
}

function envFlag(value: string | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function isManagedProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.CURSOR_APP_ID?.trim()) || Boolean(env.VERCEL?.trim());
}

export function trustForwardedHost(env: NodeJS.ProcessEnv = process.env): boolean {
  return envFlag(env.TRUST_PROXY) || envFlag(env.CYPRESSBOUND_TRUST_PROXY) || isManagedProxy(env);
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

const FIRST_PARTY_HOSTS = new Set([
  "cypressbound.apps.grok.bot",
  "cypressbound.com",
  "www.cypressbound.com",
]);

const FIRST_PARTY_ORIGINS = new Set([
  "https://cypressbound.apps.grok.bot",
  "https://cypressbound.com",
  "https://www.cypressbound.com",
]);

function hostnameOf(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed : trimmed.slice(0, end + 1);
  }
  return trimmed.split(":")[0] ?? "";
}

function isLoopbackHost(host: string): boolean {
  const hostname = hostnameOf(host);
  return hostname === "localhost"
    || hostname === "127.0.0.1"
    || hostname === "0.0.0.0"
    || hostname === "[::1]"
    || hostname === "::1";
}

function originAllowed(request: Request, origin: string): boolean {
  if (!origin || origin === "null") return false;
  const self = requestSelfOrigin(request);
  if (self && origin === self) return true;
  if (configuredAllowedOrigins().includes(origin)) return true;
  if (corsOriginAllowed(origin)) return true;
  if (FIRST_PARTY_ORIGINS.has(origin)) return true;
  const url = new URL(request.url);
  const hostHeader = firstHeader(request, "host") || url.host;
  const site = request.headers.get("sec-fetch-site")?.trim().toLowerCase() ?? "";
  try {
    const originUrl = new URL(origin);
    if (
      site === "same-origin"
      && hostHeader
      && originUrl.host === hostHeader
      && origin === `https://${hostHeader}`
    ) {
      return true;
    }
    const forwardedHost = firstHeader(request, "x-forwarded-host").toLowerCase();
    if (
      site === "same-origin"
      && isLoopbackHost(hostHeader)
      && forwardedHost
      && FIRST_PARTY_HOSTS.has(hostnameOf(forwardedHost))
      && originUrl.protocol === "https:"
      && originUrl.host === forwardedHost
      && origin === `https://${forwardedHost}`
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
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
  if (!csrfHeaderOk(request)) return false;
  const origin = request.headers.get("origin")?.trim() ?? "";
  if (origin) return originAllowed(request, origin);
  // The published proxy can strip Origin, Referer, and Sec-Fetch-Site.
  // A same-app CSRF header cannot be set by a cross-site form post.
  return true;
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
  const avatar = url.pathname.includes("/avatar")
    || url.pathname.includes("/branding/logo")
    || url.pathname.includes("/employee-photos")
    || url.pathname.includes("/employee-records");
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
  if (!(await verifiedBearer(request)) && !csrfHeaderOk(request)) {
    return Response.json({
      error: "This request did not come from the CypressBound app.",
      code: "CSRF_FAILED",
      reason: "csrf-header absent",
    }, { status: 403 });
  }
  if (!(await requireSameOrigin(request))) {
    return Response.json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, { status: 403 });
  }
  return null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
