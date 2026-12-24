// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
const DEV_ORIGINS = [
  "http://localhost:43123",
  "http://127.0.0.1:43123",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

export function corsAllowlist(): string[] {
  const configured = (process.env.CYPRESSBOUND_CORS_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const production = process.env.NODE_ENV === "production" && Boolean(process.env.CURSOR_APP_ID || process.env.VERCEL);
  return ["capacitor://localhost", "https://localhost", ...configured, ...(production ? [] : DEV_ORIGINS)];
}

export function corsOriginAllowed(origin: string | null): boolean {
  if (!origin) return false;
  return corsAllowlist().includes(origin);
}

export function corsHeaders(origin: string | null): Record<string, string> {
  if (!corsOriginAllowed(origin)) return {};
  const headers: Record<string, string> = {
    "access-control-allow-origin": origin as string,
    "access-control-allow-headers": "Authorization, Content-Type, Idempotency-Key, X-Store-Id, X-Request-Id, X-CypressBound-CSRF",
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "access-control-expose-headers": "X-Request-Id, Retry-After, Idempotent-Replayed",
    vary: "Origin",
  };
  if (origin && !origin.startsWith("capacitor://") && origin !== "https://localhost") {
    headers["access-control-allow-credentials"] = "true";
  }
  return headers;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
