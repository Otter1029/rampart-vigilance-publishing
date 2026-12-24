// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { sql, sqlOne } from "./db";
import { clientIp, takePersistedRateLimit } from "./rate-limit";
import { sendStaffMail, staffMailHtml } from "./staff-mail";

const scrypt = promisify(scryptCb);

export const STAFF_COOKIE = "cypressbound_staff";
export const STAFF_SIGNED_OUT_COOKIE = "cypressbound_staff_signed_out";
export const OWNER_LOGIN_EMAIL = "thursday7854@aol.com";
const SESSION_DAYS = 14;
const RESET_MINUTES = 60;
const INVITE_HOURS = 72;
const GENERIC_SIGN_IN = "That email or password did not match.";
const GENERIC_RESET = "If that email has a CypressBound account, we sent a reset link.";

export type StaffAccount = {
  id: string;
  email: string;
  user_sub: string;
  display_name: string | null;
  password_hash: string | null;
  status: string;
};

export type RequestIdentity = {
  sub: string;
  name: string;
  email: string;
  stage: string;
  simulated: boolean;
  kind: string;
  appVisibility?: string;
  teamRole?: string;
};

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message, needsSignIn: status === 401 }, { status, headers: { "cache-control": "private, no-store" } });
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function passwordLooksValid(password: string): boolean {
  return password.length >= 10 && password.length <= 200;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, 32)) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, saltText, hashText] = stored.split("$");
  if (!saltText || !hashText) return false;
  const derived = (await scrypt(password, Buffer.from(saltText, "base64url"), 32)) as Buffer;
  const expected = Buffer.from(hashText, "base64url");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieValue(request: Request, name: string): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function requestIsHttps(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0]?.trim().toLowerCase() ?? "";
  if (host === "cypressbound.apps.grok.bot" || host.endsWith(".apps.grok.bot")) return true;
  return new URL(request.url).protocol === "https:";
}

export function staffCookie(request: Request, token: string, maxAge: number): string {
  const secure = requestIsHttps(request) ? "; Secure" : "";
  return `${STAFF_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearStaffCookie(request: Request): string {
  const secure = requestIsHttps(request) ? "; Secure" : "";
  return `${STAFF_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function signedOutCookie(request: Request, on: boolean): string {
  const secure = requestIsHttps(request) ? "; Secure" : "";
  return `${STAFF_SIGNED_OUT_COOKIE}=${on ? "1" : ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${on ? 60 * 60 * 24 * 14 : 0}${secure}`;
}

export async function ensureOwnerStaffAccount(): Promise<void> {
  const owner = await sqlOne<{ user_sub: string; display_name: string | null }>(
    `select m.user_sub, m.display_name
       from store_memberships m
       join stores s on s.id = m.store_id
      where s.is_flagship = true and m.role = 'OWNER'
      order by m.created_at
      limit 1`,
  );
  if (!owner) return;
  const existing = await sqlOne<{ id: string }>(
    `select id from staff_accounts where user_sub = $1 or email = $2`,
    [owner.user_sub, OWNER_LOGIN_EMAIL],
  );
  if (existing) return;
  await sql(
    `insert into staff_accounts (email, user_sub, display_name, status)
     values ($1,$2,$3,'ACTIVE')`,
    [OWNER_LOGIN_EMAIL, owner.user_sub, owner.display_name || "Store owner"],
  );
}

export async function readStaffSession(request: Request): Promise<StaffAccount | null> {
  const token = cookieValue(request, STAFF_COOKIE);
  if (!token) return null;
  const row = await sqlOne<StaffAccount>(
    `select a.id, a.email, a.user_sub, a.display_name, a.password_hash, a.status
       from staff_sessions s
       join staff_accounts a on a.id = s.account_id
      where s.token_hash = $1
        and s.revoked_at is null
        and s.expires_at > now()`,
    [hashToken(token)],
  );
  return row;
}

function localDevIdentity(): boolean {
  return process.env.NODE_ENV !== "production" && !(process.env.CURSOR_APP_ID ?? "").trim() && !(process.env.VERCEL ?? "").trim();
}

function fromViewer(identity: VerifiedIdentity): RequestIdentity {
  return {
    sub: identity.sub,
    name: identity.name || identity.sub,
    email: identity.email || "",
    stage: identity.stage,
    simulated: identity.simulated,
    kind: identity.kind,
    appVisibility: identity.appVisibility,
    teamRole: "teamRole" in identity ? identity.teamRole : undefined,
  };
}

export async function resolveRequestIdentity(request: Request): Promise<RequestIdentity | Response> {
  const staff = await readStaffSession(request);
  if (staff) {
    if (staff.status !== "ACTIVE") return jsonError("This staff account is turned off.", 401);
    return {
      sub: staff.user_sub,
      name: staff.display_name || staff.email,
      email: staff.email,
      stage: "production",
      simulated: false,
      kind: "person",
    };
  }

  const signedOut = cookieValue(request, STAFF_SIGNED_OUT_COOKIE) === "1";
  const viewer = await getIdentity(request);
  if (!viewer.verified) return jsonError("Sign in with a verified store account.", 401);
  const identity = viewer;
  if (identity.simulated && (!localDevIdentity() || signedOut)) {
    return jsonError("Sign in with a verified store account.", 401);
  }
  const linked = await sqlOne<{ status: string }>(`select status from staff_accounts where user_sub = $1`, [identity.sub]);
  if (linked && linked.status !== "ACTIVE") return jsonError("This staff account is turned off.", 401);
  return fromViewer(identity);
}

async function issueSession(accountId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql(
    `insert into staff_sessions (account_id, token_hash, expires_at)
     values ($1,$2, now() + ($3 || ' days')::interval)`,
    [accountId, hashToken(token), String(SESSION_DAYS)],
  );
  return token;
}

export async function signInWithPassword(request: Request, emailRaw: string, password: string): Promise<Response> {
  const email = normalizeEmail(emailRaw);
  const ip = clientIp(request);
  const ipOk = await takePersistedRateLimit(`staff-signin-ip:${ip}`, 8, Date.now(), 15 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-signin-email:${email || "blank"}`, 8, Date.now(), 15 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many sign-in tries. Wait a few minutes and try again." }, { status: 429 });
  }
  await ensureOwnerStaffAccount();
  const account = email
    ? await sqlOne<StaffAccount>(`select id, email, user_sub, display_name, password_hash, status from staff_accounts where email = $1`, [email])
    : null;
  const dummy = "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const matched = await verifyPassword(password, account?.password_hash ?? dummy);
  if (!account || account.status !== "ACTIVE" || !account.password_hash || !matched) {
    return Response.json({ error: GENERIC_SIGN_IN }, { status: 401 });
  }
  const token = await issueSession(account.id);
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", staffCookie(request, token, SESSION_DAYS * 24 * 60 * 60));
  headers.append("set-cookie", signedOutCookie(request, false));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

export async function signOutStaff(request: Request): Promise<Response> {
  const token = cookieValue(request, STAFF_COOKIE);
  if (token) {
    await sql(`update staff_sessions set revoked_at = now() where token_hash = $1 and revoked_at is null`, [hashToken(token)]);
  }
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", clearStaffCookie(request));
  headers.append("set-cookie", signedOutCookie(request, true));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

function appOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host") || new URL(request.url).host;
  const proto = requestIsHttps(request) ? "https" : "http";
  if (host === "cypressbound.apps.grok.bot" || forwardedHost === "cypressbound.apps.grok.bot") {
    return "https://cypressbound.apps.grok.bot";
  }
  return `${proto}://${host}`;
}

async function issueAuthToken(accountId: string, purpose: "RESET" | "INVITE", hours: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql(`update staff_auth_tokens set used_at = now() where account_id = $1 and purpose = $2 and used_at is null`, [accountId, purpose]);
  await sql(
    `insert into staff_auth_tokens (account_id, purpose, token_hash, expires_at)
     values ($1,$2,$3, now() + ($4 || ' hours')::interval)`,
    [accountId, purpose, hashToken(token), String(hours)],
  );
  return token;
}

export async function requestPasswordReset(request: Request, emailRaw: string): Promise<Response> {
  const email = normalizeEmail(emailRaw);
  const ip = clientIp(request);
  const ipOk = await takePersistedRateLimit(`staff-reset-ip:${ip}`, 5, Date.now(), 60 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-reset-email:${email || "blank"}`, 5, Date.now(), 60 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many reset tries. Wait a bit and try again." }, { status: 429 });
  }
  await ensureOwnerStaffAccount();
  const account = email
    ? await sqlOne<StaffAccount>(`select id, email, user_sub, display_name, password_hash, status from staff_accounts where email = $1`, [email])
    : null;
  if (account && account.status === "ACTIVE") {
    const token = await issueAuthToken(account.id, "RESET", RESET_MINUTES / 60);
    const url = `${appOrigin(request)}/reset-password?token=${encodeURIComponent(token)}`;
    const intro = account.password_hash
      ? "Use this link to choose a new CypressBound password."
      : "Use this link to set your CypressBound password for the first time.";
    await sendStaffMail({
      to: account.email,
      subject: account.password_hash ? "Reset your CypressBound password" : "Set your CypressBound password",
      text: `${intro}\n\n${url}\n\nThe Printed Page\n610 Highway 39, Unit B, Ingram, TX 78025`,
      html: staffMailHtml({
        heading: account.password_hash ? "Reset your password" : "Set your password",
        intro,
        actionLabel: account.password_hash ? "Reset password" : "Set your password",
        actionUrl: url,
      }),
    });
  }
  return Response.json({ ok: true, message: GENERIC_RESET }, { headers: { "cache-control": "private, no-store" } });
}

export async function consumePasswordToken(token: string, password: string): Promise<Response> {
  if (!passwordLooksValid(password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  const row = await sqlOne<{ id: string; account_id: string; status: string }>(
    `select t.id, t.account_id, a.status
       from staff_auth_tokens t
       join staff_accounts a on a.id = t.account_id
      where t.token_hash = $1
        and t.used_at is null
        and t.expires_at > now()`,
    [hashToken(token)],
  );
  if (!row || row.status !== "ACTIVE") {
    return Response.json({ error: "That reset link is no longer valid. Ask for a new one." }, { status: 400 });
  }
  const passwordHash = await hashPassword(password);
  await sql(`update staff_auth_tokens set used_at = now() where id = $1`, [row.id]);
  await sql(
    `update staff_accounts set password_hash = $2, password_set_at = now(), updated_at = now() where id = $1`,
    [row.account_id, passwordHash],
  );
  await sql(`update staff_sessions set revoked_at = now() where account_id = $1 and revoked_at is null`, [row.account_id]);
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}

export async function setSignedInPassword(request: Request, password: string): Promise<Response> {
  const staff = await readStaffSession(request);
  const identity = staff ? null : await resolveRequestIdentity(request);
  if (!staff && identity instanceof Response) return identity;
  const userSub = staff?.user_sub ?? (identity && !(identity instanceof Response) ? identity.sub : "");
  if (!passwordLooksValid(password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  await ensureOwnerStaffAccount();
  let account = await sqlOne<StaffAccount>(
    `select id, email, user_sub, display_name, password_hash, status from staff_accounts where user_sub = $1`,
    [userSub],
  );
  if (!account && identity && !(identity instanceof Response) && identity.email) {
    const email = normalizeEmail(identity.email);
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status)
       values ($1,$2,$3,'ACTIVE')
       on conflict (user_sub) do nothing`,
      [email, userSub, identity.name],
    );
    account = await sqlOne<StaffAccount>(
      `select id, email, user_sub, display_name, password_hash, status from staff_accounts where user_sub = $1`,
      [userSub],
    );
  }
  if (!account || account.status !== "ACTIVE") {
    return Response.json({ error: "Sign in with a CypressBound store account." }, { status: 401 });
  }
  const passwordHash = await hashPassword(password);
  await sql(
    `update staff_accounts set password_hash = $2, password_set_at = now(), updated_at = now() where id = $1`,
    [account.id, passwordHash],
  );
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}

export async function inviteStaff(input: {
  request: Request;
  storeId: string;
  invitedBy: string;
  emailRaw: string;
  displayName: string;
  role: string;
}): Promise<{ ok: true } | Response> {
  const email = normalizeEmail(input.emailRaw);
  if (!email.includes("@")) return Response.json({ error: "Enter a staff email address." }, { status: 400 });
  if (input.role !== "CO_OWNER_MANAGER" && input.role !== "CLERK") {
    return Response.json({ error: "Choose manager or clerk." }, { status: 400 });
  }
  let account = await sqlOne<StaffAccount>(
    `select id, email, user_sub, display_name, password_hash, status from staff_accounts where email = $1`,
    [email],
  );
  if (account) {
    const existingRole = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      [account.user_sub, input.storeId],
    );
    if (existingRole?.role === "OWNER") {
      return Response.json({ error: "The store owner already has access. Invite a manager or clerk." }, { status: 400 });
    }
  }
  if (!account) {
    const userSub = `staff:${randomBytes(12).toString("hex")}`;
    await sql(
      `insert into staff_accounts (email, user_sub, display_name, status) values ($1,$2,$3,'ACTIVE')`,
      [email, userSub, input.displayName || email],
    );
    account = await sqlOne<StaffAccount>(
      `select id, email, user_sub, display_name, password_hash, status from staff_accounts where email = $1`,
      [email],
    );
  }
  if (!account) return Response.json({ error: "Could not add that staff member." }, { status: 500 });
  if (account.status !== "ACTIVE") {
    await sql(`update staff_accounts set status = 'ACTIVE', updated_at = now() where id = $1`, [account.id]);
  }
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name)
     values ($1,$2,$3,$4)
     on conflict (user_sub, store_id) do update set role = excluded.role, display_name = excluded.display_name, updated_at = now()`,
    [account.user_sub, input.storeId, input.role, input.displayName || account.display_name || email],
  );
  await sql(
    `insert into staff_invites (store_id, account_id, email, role, invited_by)
     values ($1,$2,$3,$4,$5)
     on conflict (store_id, account_id) do update set role = excluded.role, email = excluded.email`,
    [input.storeId, account.id, email, input.role, input.invitedBy],
  );
  const token = await issueAuthToken(account.id, account.password_hash ? "RESET" : "INVITE", INVITE_HOURS);
  const url = `${appOrigin(input.request)}/reset-password?token=${encodeURIComponent(token)}`;
  await sendStaffMail({
    to: email,
    subject: "You are invited to CypressBound",
    text: `Set your password to join the store.\n\n${url}\n\nThe Printed Page\n610 Highway 39, Unit B, Ingram, TX 78025`,
    html: staffMailHtml({
      heading: "Set your password",
      intro: "You were invited to CypressBound. Use this link to set your password.",
      actionLabel: "Set your password",
      actionUrl: url,
    }),
  });
  return { ok: true };
}

export { GENERIC_SIGN_IN, GENERIC_RESET };
