// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const CSRF_HEADER = "x-cypressbound-csrf";
export const CSRF_TOKEN = "cypressbound";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function csrfHeaderValue(request: Request): string {
  return request.headers.get(CSRF_HEADER)?.trim() ?? "";
}

export function csrfHeaderOk(request: Request): boolean {
  return csrfHeaderValue(request) === CSRF_TOKEN;
}

export function withCsrfHeaders(init?: RequestInit): RequestInit {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (MUTATING.has(method)) headers.set(CSRF_HEADER, CSRF_TOKEN);
  return { ...init, headers };
}

export function csrfFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  return fetch(input, withCsrfHeaders({ ...init, method, headers }));
}
