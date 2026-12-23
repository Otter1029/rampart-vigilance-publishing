// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomUUID } from "node:crypto";
import { corsOriginAllowed } from "./api-cors";

export { corsAllowlist, corsHeaders, corsOriginAllowed } from "./api-cors";

export const API_VERSION = "v1";

export type ApiError = {
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

export type ApiMeta = {
  request_id: string;
  store_id: string | null;
  api_version: typeof API_VERSION;
  pagination?: { cursor: string | null; next_cursor: string | null; limit: number };
};

export type ApiEnvelope<T> = {
  data: T | null;
  error: ApiError | null;
  meta: ApiMeta;
};

export function requestId(request: Request): string {
  const supplied = request.headers.get("x-request-id")?.trim();
  return supplied && supplied.length <= 80 ? supplied : `req_${randomUUID()}`;
}

export function apiOk<T>(
  request: Request,
  data: T,
  status = 200,
  storeId: string | null = null,
  extraHeaders?: Record<string, string>,
): Response {
  const body: ApiEnvelope<T> = {
    data,
    error: null,
    meta: { request_id: requestId(request), store_id: storeId, api_version: API_VERSION },
  };
  return Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store", "x-request-id": body.meta.request_id, ...extraHeaders },
  });
}

export function apiFail(
  request: Request,
  status: number,
  code: string,
  message: string,
  storeId: string | null = null,
  details?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  const body: ApiEnvelope<null> = {
    data: null,
    error: { code, message, ...(details ? { details } : {}) },
    meta: { request_id: requestId(request), store_id: storeId, api_version: API_VERSION },
  };
  return Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store", "x-request-id": body.meta.request_id, ...extraHeaders },
  });
}

export function payloadHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([key, nested]) => [key, sortValue(nested)]));
  }
  return value;
}

export function requireSameOrigin(request: Request): boolean {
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

export function csrfOk(request: Request): boolean {
  return requireSameOrigin(request);
}

export function jsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "application/json";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
