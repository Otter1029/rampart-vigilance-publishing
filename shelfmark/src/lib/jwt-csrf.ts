// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
// Edge-safe JWT check for CSRF. Middleware cannot import node:crypto or the database.

const LOCAL_DEV_JWT = "cypressbound-local-dev-jwt";

export function csrfJwtSecret(): string | null {
  const fromEnv = process.env.CYPRESSBOUND_JWT_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === "production") return null;
  return LOCAL_DEV_JWT;
}

function base64Url(bytes: ArrayBuffer): string {
  const bin = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return atob(padded);
}

function timingSafeEqualText(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

async function hmacBase64Url(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return base64Url(signature);
}

export async function verifiedStaffBearer(token: string, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const secret = csrfJwtSecret();
  if (!secret || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [header, payload, signature] = parts;
  const expected = await hmacBase64Url(secret, `${header}.${payload}`);
  if (!timingSafeEqualText(signature, expected)) return false;
  try {
    const claims = JSON.parse(decodeBase64Url(payload)) as { aud?: string; sub?: string; sid?: string; exp?: number };
    if (claims.aud !== "cypressbound-api" || !claims.sub || !claims.sid) return false;
    if (typeof claims.exp !== "number" || claims.exp <= now) return false;
    return true;
  } catch {
    return false;
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
