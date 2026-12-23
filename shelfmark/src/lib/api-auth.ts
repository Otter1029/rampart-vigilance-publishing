// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { sql, sqlOne } from "./db";

export type AccessClaims = {
  sub: string;
  sid: string;
  aud: "cypressbound-api";
  stage: string;
  iat: number;
  exp: number;
  jti: string;
};

const runtimeSecrets = globalThis as unknown as { cypressJwt?: string };

const ACCESS_TTL = 900;
const REFRESH_TTL = 2_592_000;

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

export async function jwtSecret(): Promise<string> {
  const fromEnv = process.env.CYPRESSBOUND_JWT_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CYPRESSBOUND_JWT_SECRET is required in production.");
  }
  runtimeSecrets.cypressJwt ??= randomBytes(32).toString("hex");
  return runtimeSecrets.cypressJwt;
}

export async function customerJwtSecret(): Promise<string> {
  const fromEnv = process.env.CYPRESSBOUND_CUSTOMER_JWT_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CYPRESSBOUND_CUSTOMER_JWT_SECRET is required in production.");
  }
  return `${await jwtSecret()}:customer`;
}

export async function signAccessToken(sub: string, sid: string, now = Math.floor(Date.now() / 1000), stage = "production"): Promise<string> {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: AccessClaims = {
    sub,
    sid,
    aud: "cypressbound-api",
    stage,
    iat: now,
    exp: now + ACCESS_TTL,
    jti: randomUUID(),
  };
  const payload = b64url(JSON.stringify(claims));
  const secret = await jwtSecret();
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export async function verifyAccessToken(token: string, now = Math.floor(Date.now() / 1000)): Promise<AccessClaims | "expired" | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const secret = await jwtSecret();
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AccessClaims;
    if (claims.aud !== "cypressbound-api" || !claims.sub || !claims.sid) return null;
    if (!claims.stage) claims.stage = "production";
    if (claims.exp <= now) return "expired";
    return claims;
  } catch {
    return null;
  }
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function issueTokenPair(input: {
  userSub: string;
  deviceId?: string | null;
  platform?: string | null;
  appVersion?: string | null;
  stage?: string;
}): Promise<{ access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; refresh_expires_in: number; family_id: string }> {
  const familyId = randomUUID();
  const refresh = newRefreshToken();
  await sql(
    `insert into auth_refresh_tokens (user_sub, family_id, token_hash, device_id, platform, app_version, expires_at)
     values ($1,$2,$3,$4,$5,$6, now() + ($7 || ' seconds')::interval)`,
    [input.userSub, familyId, hashRefreshToken(refresh), input.deviceId ?? null, input.platform ?? null, input.appVersion ?? null, String(REFRESH_TTL)],
  );
  return {
    access_token: await signAccessToken(input.userSub, familyId, Math.floor(Date.now() / 1000), input.stage || "production"),
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
    refresh_token: refresh,
    refresh_expires_in: REFRESH_TTL,
    family_id: familyId,
  };
}

export async function rotateRefreshToken(refreshToken: string): Promise<
  | { ok: true; access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; refresh_expires_in: number }
  | { ok: false; code: "REFRESH_INVALID" }
> {
  const hash = hashRefreshToken(refreshToken);
  const row = await sqlOne<{
    id: string;
    user_sub: string;
    family_id: string;
    used_at: string | null;
    revoked_at: string | null;
    expires_at: string;
    device_id: string | null;
    platform: string | null;
    app_version: string | null;
  }>(`select id, user_sub, family_id, used_at::text, revoked_at::text, expires_at::text, device_id, platform, app_version
      from auth_refresh_tokens where token_hash = $1`, [hash]);
  if (!row) return { ok: false, code: "REFRESH_INVALID" };
  if (row.revoked_at || Date.parse(row.expires_at) <= Date.now()) return { ok: false, code: "REFRESH_INVALID" };
  if (row.used_at) {
    await sql(
      `update auth_refresh_tokens set revoked_at = now(), revoke_reason = 'REUSE_DETECTED'
       where family_id = $1 and revoked_at is null`,
      [row.family_id],
    );
    return { ok: false, code: "REFRESH_INVALID" };
  }
  const next = newRefreshToken();
  await sql(`update auth_refresh_tokens set used_at = now(), revoke_reason = 'ROTATED' where id = $1`, [row.id]);
  await sql(
    `insert into auth_refresh_tokens (user_sub, family_id, token_hash, parent_id, device_id, platform, app_version, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7, now() + ($8 || ' seconds')::interval)`,
    [row.user_sub, row.family_id, hashRefreshToken(next), row.id, row.device_id, row.platform, row.app_version, String(REFRESH_TTL)],
  );
  return {
    ok: true,
    access_token: await signAccessToken(row.user_sub, row.family_id),
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
    refresh_token: next,
    refresh_expires_in: REFRESH_TTL,
  };
}

export async function revokeRefresh(input: { userSub: string; refreshToken?: string | null; scope: "device" | "all" }): Promise<void> {
  if (input.scope === "all") {
    await sql(
      `update auth_refresh_tokens set revoked_at = coalesce(revoked_at, now()), revoke_reason = coalesce(revoke_reason, 'LOGOUT')
       where user_sub = $1 and revoked_at is null`,
      [input.userSub],
    );
    return;
  }
  if (!input.refreshToken) return;
  const row = await sqlOne<{ family_id: string }>(
    `select family_id from auth_refresh_tokens where token_hash = $1 and user_sub = $2`,
    [hashRefreshToken(input.refreshToken), input.userSub],
  );
  if (!row) return;
  await sql(
    `update auth_refresh_tokens set revoked_at = coalesce(revoked_at, now()), revoke_reason = coalesce(revoke_reason, 'LOGOUT')
     where family_id = $1 and revoked_at is null`,
    [row.family_id],
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
