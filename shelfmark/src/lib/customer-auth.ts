// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import { sql, sqlOne } from "./db";
import { customerJwtSecret } from "./api-auth";
import { deriveSigningKey } from "./secrets";
import { runWithTenant } from "./tenant-context";
import { clientIp } from "./rate-limit";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;
const ACCESS_TTL = 900;
const REFRESH_TTL = 2_592_000;
const MAGIC_TTL_MS = 15 * 60 * 1000;

export type CustomerClaims = {
  sub: string;
  sid: string;
  store_id: string;
  aud: "cypressbound:customer";
  exp: number;
  iat: number;
};

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const SCRYPT_N = 32768;
const LEGACY_SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const DUMMY_SALT = Buffer.alloc(16, 9);

function parsePasswordHash(stored: string | null): { salt: Buffer; hash: Buffer; n: number; r: number; p: number } | null {
  if (!stored?.startsWith("scrypt$")) return null;
  const parts = stored.split("$");
  if (parts.length === 3) {
    const salt = Buffer.from(parts[1] ?? "", "base64url");
    const hash = Buffer.from(parts[2] ?? "", "base64url");
    if (!salt.length || !hash.length) return null;
    return { salt, hash, n: LEGACY_SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P };
  }
  if (parts.length === 6) {
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4] ?? "", "base64url");
    const hash = Buffer.from(parts[5] ?? "", "base64url");
    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || n < 2 || r < 1 || p < 1 || !salt.length || !hash.length) return null;
    if (n > 2 ** 20 || r > 16 || p > 4 || (n & (n - 1)) !== 0) return null;
    return { salt, hash, n, r, p };
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM })) as Buffer;
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  let derived: Buffer;
  try {
    derived = (await scrypt(
      password,
      parsed?.salt ?? DUMMY_SALT,
      32,
      { N: parsed?.n ?? SCRYPT_N, r: parsed?.r ?? SCRYPT_R, p: parsed?.p ?? SCRYPT_P, maxmem: SCRYPT_MAXMEM },
    )) as Buffer;
  } catch {
    derived = Buffer.alloc(32);
  }
  if (!parsed) return false;
  return derived.length === parsed.hash.length && timingSafeEqual(derived, parsed.hash);
}

export function customerPasswordNeedsRehash(stored: string | null): boolean {
  const parsed = parsePasswordHash(stored);
  return Boolean(parsed && parsed.n < SCRYPT_N);
}

export async function signCustomerToken(sub: string, sid: string, storeId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: CustomerClaims = { sub, sid, store_id: storeId, aud: "cypressbound:customer", iat: now, exp: now + ACCESS_TTL };
  const payload = b64url(JSON.stringify(claims));
  const signature = createHmac("sha256", await customerJwtSecret()).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export async function verifyCustomerToken(token: string): Promise<CustomerClaims | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = createHmac("sha256", await customerJwtSecret()).update(`${header}.${payload}`).digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CustomerClaims;
    if (claims.aud !== "cypressbound:customer" || !claims.sub || !claims.sid || !claims.store_id || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function customerCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function readCookie(request: Request, name: string): string {
  const raw = request.headers.get("cookie") ?? "";
  const match = raw.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

export async function issueCustomerSession(accountId: string, storeId: string) {
  const sid = randomUUID();
  const refresh = randomBytes(32).toString("base64url");
  await sql(
    `insert into customer_refresh_tokens (store_id, account_id, sid, token_hash, expires_at)
     values ($1,$2,$3,$4, now() + interval '30 days')`,
    [storeId, accountId, sid, hashToken(refresh)],
  );
  return {
    access_token: await signCustomerToken(accountId, sid, storeId),
    refresh_token: refresh,
    expires_in: ACCESS_TTL,
    refresh_expires_in: REFRESH_TTL,
    sid,
  };
}

export async function requireCustomer(request: Request): Promise<CustomerClaims | Response> {
  const bearer = request.headers.get("authorization");
  const token = bearer?.toLowerCase().startsWith("bearer ")
    ? bearer.slice(7).trim()
    : readCookie(request, "__Host-cb_customer");
  const claims = token ? await verifyCustomerToken(token) : null;
  if (!claims) {
    return Response.json({ error: "Sign in to your customer account." }, { status: 401, headers: { "cache-control": "private, no-store" } });
  }
  return runWithTenant(
    { userSub: `customer:${claims.sub}`, storeId: claims.store_id, role: "CUSTOMER" },
    async () => {
      const session = await sqlOne<{ id: string }>(
        `select t.id
           from customer_refresh_tokens t
           join customer_accounts a on a.store_id = t.store_id and a.id = t.account_id
           join stores s on s.id = t.store_id
          where t.store_id = $1
            and t.account_id = $2
            and t.sid = $3
            and t.revoked_at is null
            and t.expires_at > now()
            and a.deleted_at is null
            and s.closed_at is null`,
        [claims.store_id, claims.sub, claims.sid],
      );
      if (!session) return Response.json({ error: "Sign in to your customer account." }, { status: 401 });
      return claims;
    },
  );
}

export async function withCustomer(
  request: Request,
  handler: (claims: CustomerClaims) => Promise<Response>,
): Promise<Response> {
  const claims = await requireCustomer(request);
  if (claims instanceof Response) return claims;
  return runWithTenant(
    { userSub: `customer:${claims.sub}`, storeId: claims.store_id, role: "CUSTOMER" },
    () => handler(claims),
  );
}

export async function revokeOtherCustomerSessions(storeId: string, accountId: string, keepSid: string): Promise<void> {
  await sql(
    `update customer_refresh_tokens
        set revoked_at = now()
      where store_id = $1 and account_id = $2 and sid <> $3 and revoked_at is null`,
    [storeId, accountId, keepSid],
  );
}

export async function revokeStoreCustomerSessions(storeId: string): Promise<void> {
  await sql(
    `update customer_refresh_tokens
        set revoked_at = now()
      where store_id = $1 and revoked_at is null`,
    [storeId],
  );
}

export async function createMagicLink(storeId: string, accountId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql(
    `insert into customer_magic_links (store_id, account_id, token_hash, expires_at)
     values ($1,$2,$3, now() + interval '15 minutes')`,
    [storeId, accountId, hashToken(token)],
  );
  return token;
}

export function magicLinkFresh(expiresAt: string, usedAt: string | null): boolean {
  return !usedAt && Date.parse(expiresAt) > Date.now() && Date.now() - (Date.parse(expiresAt) - MAGIC_TTL_MS) < MAGIC_TTL_MS + 1000;
}

export function devLinksEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.CYPRESSBOUND_DEV_LINKS === "1";
}

export function unsubscribeToken(storeId: string, email: string): string {
  const secret = deriveSigningKey("cypressbound:newsletter-unsubscribe:v1");
  return createHmac("sha256", secret).update(`${storeId}|${email}`).digest("base64url");
}

export function ipHash(request: Request): string {
  return createHash("sha256").update(clientIp(request)).digest("hex");
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
