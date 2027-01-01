// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import { getIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { sql, sqlOne, withTransaction } from "./db";
import { clientIp, takePersistedRateLimit } from "./rate-limit";
import { sendStaffMail, staffMailHtml, staffMailStore } from "./staff-mail";
import { staffDisplayName, usableStaffName } from "./staff-display";
import { staffEmailDeliveryEnabled, staffLinkOrigin } from "./staff-origin";
import { PILOT_OTHER_STORE, belongsToAnotherStore, singleStorePilotOn } from "./pilot";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const LEGACY_SCRYPT_N = 16384;
const DUMMY_SALT = Buffer.alloc(16, 7);

export const STAFF_COOKIE = "cypressbound_staff";
export const STAFF_SIGNED_OUT_COOKIE = "cypressbound_staff_signed_out";
export const OWNER_LOGIN_EMAIL = "thursday7854@aol.com";
const SESSION_DAYS = 14;
const RESET_MINUTES = 60;
const INVITE_HOURS = 72;
const GENERIC_SIGN_IN = "That email or password did not match.";
const GENERIC_RESET = "If that email has a CypressBound account, we sent a reset link.";
const IN_PERSON_RESET = "Ask your store owner or manager to reset your password.";

export function staffSignInLimit(): number {
  if (process.env.NODE_ENV === "production") return 8;
  return process.env.CYPRESSBOUND_E2E === "1" ? 80 : 8;
}

export type StaffAccount = {
  id: string;
  email: string;
  user_sub: string;
  display_name: string | null;
  password_set: boolean;
  status: string;
};

export type RequestIdentity = {
  sub: string;
  name: string;
  email: string;
  stage: string;
  simulated: boolean;
  kind: string;
  verified: boolean;
  emailVerified: boolean;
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
    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || n < 2 || r < 1 || p < 1 || !salt.length || !hash.length) {
      return null;
    }
    if (n > 2 ** 20 || r > 16 || p > 4 || (n & (n - 1)) !== 0) return null;
    return { salt, hash, n, r, p };
  }
  return null;
}

async function derivePassword(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  try {
    return (await scrypt(password, salt, 32, { N: n, r, p, maxmem: SCRYPT_MAXMEM })) as Buffer;
  } catch {
    return Buffer.alloc(32);
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await derivePassword(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  const derived = await derivePassword(
    password,
    parsed?.salt ?? DUMMY_SALT,
    parsed?.n ?? SCRYPT_N,
    parsed?.r ?? SCRYPT_R,
    parsed?.p ?? SCRYPT_P,
  );
  if (!parsed) return false;
  return derived.length === parsed.hash.length && timingSafeEqual(derived, parsed.hash);
}

export function passwordNeedsRehash(stored: string | null): boolean {
  const parsed = parsePasswordHash(stored);
  return !parsed || parsed.n < SCRYPT_N;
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
  const host = (request.headers.get("host") || "").split(",")[0]?.trim().toLowerCase() ?? "";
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

export function resetDeliveryMessage(): string {
  return staffEmailDeliveryEnabled() ? GENERIC_RESET : IN_PERSON_RESET;
}

async function accountByEmail(email: string): Promise<StaffAccount | null> {
  return sqlOne<StaffAccount>(`select id, email, user_sub, display_name, password_set, status from app_private.staff_account_by_email($1)`, [email]);
}

async function accountBySub(userSub: string): Promise<StaffAccount | null> {
  return sqlOne<StaffAccount>(`select id, email, user_sub, display_name, password_set, status from app_private.staff_account_by_sub($1)`, [userSub]);
}

async function passwordHashForVerify(accountId: string): Promise<string | null> {
  const row = await sqlOne<{ hash: string | null }>(`select app_private.staff_password_hash_for_verify($1::uuid) as hash`, [accountId]);
  return row?.hash ?? null;
}

export async function staffAccessAllowed(userSub: string, storeId?: string | null): Promise<boolean> {
  const account = await accountBySub(userSub);
  if (account && account.status !== "ACTIVE") return false;
  if (storeId) {
    const row = await sqlOne<{ ok: boolean }>(`select app_private.staff_membership_active($1, $2::uuid) as ok`, [userSub, storeId]);
    return Boolean(row?.ok);
  }
  const active = await sqlOne<{ ok: boolean }>(`select app_private.staff_has_active_membership($1) as ok`, [userSub]);
  if (active?.ok) return true;
  const pending = await sqlOne<{ ok: boolean }>(`select app_private.staff_has_pending_membership($1) as ok`, [userSub]);
  if (pending?.ok) return true;
  const any = await sqlOne<{ ok: boolean }>(`select app_private.staff_has_any_membership($1) as ok`, [userSub]);
  return !any?.ok;
}

export async function listPendingStaffInvites(userSub: string): Promise<Array<{ store_id: string; slug: string; display_name: string; role: string }>> {
  return sql(`select store_id::text as store_id, slug, display_name, role from app_private.staff_list_pending_invites($1)`, [userSub]);
}

export async function acceptPendingStaffInvite(userSub: string, storeId: string): Promise<string> {
  if (singleStorePilotOn()) {
    const facts = await loadAccountLinkFacts(userSub);
    if (belongsToAnotherStore(facts.memberships, storeId)) {
      return "pilot_blocked";
    }
  }
  const row = await sqlOne<{ result: string }>(`select app_private.staff_accept_pending_invite($1, $2::uuid) as result`, [userSub, storeId]);
  return row?.result ?? "missing";
}

export async function ensureOwnerStaffAccount(): Promise<void> {
  await sql(`select app_private.ensure_flagship_owner_staff()`);
}

export async function ensureFlagshipAaronOwner(): Promise<void> {
  await sql(`select app_private.ensure_flagship_aaron_owner()`);
}

export async function readStaffSession(request: Request): Promise<StaffAccount | null> {
  const token = cookieValue(request, STAFF_COOKIE);
  if (!token) return null;
  return sqlOne<StaffAccount>(
    `select id, email, user_sub, display_name, password_set, status from app_private.staff_read_session($1)`,
    [hashToken(token)],
  );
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
    verified: identity.verified,
    emailVerified: identity.emailVerified,
    appVisibility: identity.appVisibility,
    teamRole: "teamRole" in identity ? identity.teamRole : undefined,
  };
}

export async function resolveRequestIdentity(request: Request): Promise<RequestIdentity | Response> {
  const staff = await readStaffSession(request);
  if (staff) {
    if (staff.status !== "ACTIVE") return jsonError("This staff account is turned off.", 401);
    if (!(await staffAccessAllowed(staff.user_sub))) return jsonError("This staff account is turned off.", 401);
    return {
      sub: staff.user_sub,
      name: staffDisplayName(staff.display_name, staff.email),
      email: staff.email,
      stage: "production",
      simulated: false,
      kind: "person",
      verified: true,
      emailVerified: true,
    };
  }

  if (cookieValue(request, STAFF_SIGNED_OUT_COOKIE) === "1") {
    return jsonError("Sign in with a verified store account.", 401);
  }
  const viewer = await getIdentity(request);
  if (!viewer.verified) return jsonError("Sign in with a verified store account.", 401);
  const identity = viewer;
  if (identity.simulated && !localDevIdentity()) {
    return jsonError("Sign in with a verified store account.", 401);
  }
  const linked = await accountBySub(identity.sub);
  if (linked && linked.status !== "ACTIVE") return jsonError("This staff account is turned off.", 401);
  if (linked && !(await staffAccessAllowed(identity.sub))) return jsonError("This staff account is turned off.", 401);
  return fromViewer(identity);
}

export async function startStaffSession(request: Request, accountId: string, body: Record<string, unknown> = { ok: true }): Promise<Response> {
  await sql(`select app_private.staff_revoke_account_access($1::uuid)`, [accountId]);
  const token = await issueSession(accountId);
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", staffCookie(request, token, SESSION_DAYS * 24 * 60 * 60));
  headers.append("set-cookie", signedOutCookie(request, false));
  return new Response(JSON.stringify(body), { status: 200, headers });
}

async function issueSession(accountId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql(
    `select app_private.staff_issue_session($1::uuid, $2, $3, null)`,
    [accountId, hashToken(token), SESSION_DAYS],
  );
  return token;
}

export async function signInWithPassword(request: Request, emailRaw: string, password: string): Promise<Response> {
  const email = normalizeEmail(emailRaw);
  const ip = clientIp(request);
  const signInLimit = staffSignInLimit();
  const ipOk = await takePersistedRateLimit(`staff-signin-ip:${ip}`, signInLimit, Date.now(), 15 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-signin-email:${email || "blank"}`, signInLimit, Date.now(), 15 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many sign-in tries. Wait a few minutes and try again." }, { status: 429 });
  }
  await ensureOwnerStaffAccount();
  const account = email ? await accountByEmail(email) : null;
  const storedHash = account ? await passwordHashForVerify(account.id) : null;
  const matched = await verifyPassword(password, storedHash);
  if (!account || account.status !== "ACTIVE" || !storedHash || !matched) {
    return Response.json({ error: GENERIC_SIGN_IN }, { status: 401 });
  }
  if (!(await staffAccessAllowed(account.user_sub))) {
    return Response.json({ error: GENERIC_SIGN_IN }, { status: 401 });
  }
  if (passwordNeedsRehash(storedHash)) {
    await sql(`select app_private.staff_rehash_password($1::uuid, $2, $3)`, [account.id, await hashPassword(password), storedHash]);
  }
  await sql(`select app_private.staff_revoke_account_access($1::uuid)`, [account.id]);
  const token = await issueSession(account.id);
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", staffCookie(request, token, SESSION_DAYS * 24 * 60 * 60));
  headers.append("set-cookie", signedOutCookie(request, false));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

export async function signOutStaff(request: Request): Promise<Response> {
  const staff = await readStaffSession(request);
  const token = cookieValue(request, STAFF_COOKIE);
  if (token) {
    await sql(`select app_private.staff_revoke_session_token($1)`, [hashToken(token)]);
  }
  let userSub = staff?.user_sub ?? "";
  if (!userSub && cookieValue(request, STAFF_SIGNED_OUT_COOKIE) !== "1") {
    const viewer = await getIdentity(request);
    if (viewer.verified && (!viewer.simulated || localDevIdentity())) userSub = viewer.sub;
  }
  if (userSub) {
    const { runWithTenant } = await import("./tenant-context");
    await runWithTenant({ userSub, storeId: null, role: null }, async () => {
      await sql(
        `update auth_refresh_tokens set revoked_at = coalesce(revoked_at, now()), revoke_reason = coalesce(revoke_reason, 'LOGOUT')
         where user_sub = $1 and revoked_at is null`,
        [userSub],
      );
    });
  }
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", clearStaffCookie(request));
  headers.append("set-cookie", signedOutCookie(request, true));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

async function lockAccountEmail(email: string): Promise<void> {
  await sql(`select app_private.staff_lock_email($1)`, [email]);
}

export async function issueRecoveryResetToken(accountId: string): Promise<string> {
  return issueAuthToken(accountId, "RESET", 1, null);
}

async function issueAuthToken(accountId: string, purpose: "RESET" | "INVITE", hours: number, storeId: string | null): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await withTransaction(async () => {
    const email = (await sqlOne<{ email: string | null }>(
      `select app_private.staff_account_email($1::uuid) as email`,
      [accountId],
    ))?.email ?? "";
    await lockAccountEmail(email);
    await sql(
      `select app_private.staff_issue_token($1::uuid, $2, $3, $4, $5::uuid)`,
      [accountId, purpose, hashToken(token), hours, storeId],
    );
  });
  return token;
}

function resetUrl(token: string): string {
  return `${staffLinkOrigin()}/reset-password?token=${encodeURIComponent(token)}`;
}

export type AccountLinkMembership = {
  storeId: string;
  role: string;
  accessStatus: string;
};

export type AccountLinkCheck = {
  callerSub: string;
  callerRole: string;
  targetSub: string;
  storeId: string;
  memberships: AccountLinkMembership[];
  createdByThisInvite: boolean;
  neverSignedIn: boolean;
  issueKind: "invite" | "handoff";
};

export function canIssueAccountLink(input: AccountLinkCheck): boolean {
  if (!input.callerSub || !input.targetSub || !input.storeId) return false;
  if (input.callerSub === input.targetSub) return false;
  if (input.callerRole !== "OWNER" && input.callerRole !== "CO_OWNER_MANAGER") return false;
  if (input.memberships.length !== 1) return false;
  if (input.memberships.some((member) => member.storeId !== input.storeId)) return false;
  if (input.issueKind === "invite" && (!input.createdByThisInvite || !input.neverSignedIn)) return false;
  if (input.memberships.some((member) => member.role === "OWNER")) return false;
  const here = input.memberships.find((member) => member.storeId === input.storeId);
  if (!here || here.accessStatus === "DISABLED") return false;
  if (input.callerRole === "OWNER") {
    if (here.role !== "CO_OWNER_MANAGER" && here.role !== "CLERK") return false;
  } else if (here.role !== "CLERK") {
    return false;
  }
  const privileged = input.memberships.some((member) => member.role === "OWNER" || member.role === "CO_OWNER_MANAGER");
  const firstTime = input.createdByThisInvite && input.neverSignedIn;
  if (privileged && !firstTime) return false;
  if (firstTime) return here.role === "CLERK" || (input.callerRole === "OWNER" && here.role === "CO_OWNER_MANAGER");
  return here.role === "CLERK" && !privileged;
}

export function canRedeemStoreLink(input: {
  storeId: string | null;
  purpose: "INVITE" | "RESET";
  memberships: AccountLinkMembership[];
  neverSignedIn: boolean;
}): boolean {
  if (!input.storeId) return true;
  const here = input.memberships.find((member) => member.storeId === input.storeId);
  if (!here || here.accessStatus === "DISABLED") return false;
  if (input.memberships.some((member) => member.storeId !== input.storeId && member.accessStatus === "ACTIVE")) return false;
  const privileged = here.role === "OWNER" || here.role === "CO_OWNER_MANAGER";
  if (input.purpose === "INVITE") {
    if (!input.neverSignedIn) return false;
    return here.role === "CLERK" || privileged;
  }
  return here.role === "CLERK" && !privileged;
}

export function canCreateStaffHandoff(input: {
  callerSub: string;
  callerRole: string;
  targetSub: string;
  targetRole: string;
}): boolean {
  return canIssueAccountLink({
    callerSub: input.callerSub,
    callerRole: input.callerRole,
    targetSub: input.targetSub,
    storeId: "store",
    memberships: [{ storeId: "store", role: input.targetRole, accessStatus: "ACTIVE" }],
    createdByThisInvite: false,
    neverSignedIn: false,
    issueKind: "handoff",
  });
}

async function loadAccountLinkFacts(targetSub: string): Promise<{
  memberships: AccountLinkMembership[];
  neverSignedIn: boolean;
}> {
  const rows = await sql<{
    store_id: string | null;
    role: string | null;
    access_status: string | null;
    password_set: boolean;
    has_session: boolean;
  }>(
    `select store_id::text as store_id, role, access_status, password_set, has_session
       from app_private.staff_account_link_facts($1)`,
    [targetSub],
  );
  const memberships = rows
    .filter((row) => row.store_id && row.role)
    .map((row) => ({
      storeId: row.store_id as string,
      role: row.role as string,
      accessStatus: row.access_status || "ACTIVE",
    }));
  const passwordSet = rows.some((row) => row.password_set);
  const hasSession = rows.some((row) => row.has_session);
  return { memberships, neverSignedIn: !passwordSet && !hasSession };
}

export async function accountLinkAllowed(input: {
  callerSub: string;
  callerRole: string;
  targetSub: string;
  storeId: string;
  createdByThisInvite?: boolean;
  issueKind: "invite" | "handoff";
}): Promise<boolean> {
  const facts = await loadAccountLinkFacts(input.targetSub);
  return canIssueAccountLink({
    callerSub: input.callerSub,
    callerRole: input.callerRole,
    targetSub: input.targetSub,
    storeId: input.storeId,
    memberships: facts.memberships,
    createdByThisInvite: Boolean(input.createdByThisInvite),
    neverSignedIn: facts.neverSignedIn,
    issueKind: input.issueKind,
  });
}

export async function createStaffHandoffLink(input: {
  storeId: string;
  userSub: string;
  callerSub: string;
  callerRole: string;
}): Promise<{ path: string } | Response> {
  if (input.userSub === input.callerSub) {
    return Response.json({ error: "You cannot make a password link for your own account." }, { status: 403 });
  }
  return withTransaction(async () => {
    const account = await accountBySub(input.userSub);
    if (!account || account.status !== "ACTIVE") {
      return Response.json({ error: "That staff member does not have a sign-in yet." }, { status: 400 });
    }
    await lockAccountEmail(account.email);
    if (singleStorePilotOn()) {
      const facts = await loadAccountLinkFacts(input.userSub);
      if (belongsToAnotherStore(facts.memberships, input.storeId)) {
        return Response.json({ error: PILOT_OTHER_STORE }, { status: 403 });
      }
    }
    const membership = await sqlOne<{ role: string; access_status: string }>(
      `select role, coalesce(access_status, 'ACTIVE') as access_status
         from store_memberships where store_id = $1 and user_sub = $2`,
      [input.storeId, input.userSub],
    );
    if (!membership) return Response.json({ error: "That staff member was not found." }, { status: 404 });
    if (membership.access_status === "DISABLED") {
      return Response.json({ error: "Turn access back on before making a link." }, { status: 400 });
    }
    if (!(await accountLinkAllowed({
      callerSub: input.callerSub,
      callerRole: input.callerRole,
      targetSub: input.userSub,
      storeId: input.storeId,
      issueKind: "handoff",
    }))) {
      return Response.json({ error: "You cannot make a password link for that account." }, { status: 403 });
    }
    const purpose = membership.access_status === "PENDING" || !account.password_set ? "INVITE" : "RESET";
    const token = await issueAuthToken(account.id, purpose, purpose === "INVITE" ? INVITE_HOURS : RESET_MINUTES / 60, input.storeId);
    return { path: `/reset-password?token=${encodeURIComponent(token)}` };
  });
}

export async function createInitialOwnerPasswordLink(storeId: string, userSub: string): Promise<{ path: string }> {
  const account = await accountBySub(userSub);
  if (!account || account.status !== "ACTIVE" || account.password_set) {
    throw new Error("The owner already has a password.");
  }
  const membership = await sqlOne<{ role: string }>(
    `select role from store_memberships where store_id = $1 and user_sub = $2`,
    [storeId, userSub],
  );
  if (membership?.role !== "OWNER") throw new Error("Owner membership is missing.");
  const token = await withTransaction(async () => {
    await lockAccountEmail(account.email);
    return issueAuthToken(account.id, "INVITE", INVITE_HOURS, storeId);
  });
  return { path: `/reset-password?token=${encodeURIComponent(token)}` };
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
  const message = resetDeliveryMessage();
  const account = email ? await accountByEmail(email) : null;
  if (account && singleStorePilotOn()) {
    const facts = await loadAccountLinkFacts(account.user_sub);
    if (facts.memberships.length > 1) {
      if (!staffEmailDeliveryEnabled()) {
        return Response.json({ ok: true, message, emailDelivery: false }, { headers: { "cache-control": "private, no-store" } });
      }
      return Response.json({ ok: true, message, emailDelivery: true }, { headers: { "cache-control": "private, no-store" } });
    }
  }
  if (!staffEmailDeliveryEnabled()) {
    return Response.json({ ok: true, message, emailDelivery: false }, { headers: { "cache-control": "private, no-store" } });
  }
  if (account && account.status === "ACTIVE" && (await staffAccessAllowed(account.user_sub))) {
    const token = await withTransaction(async () => {
      await lockAccountEmail(account.email);
      if (singleStorePilotOn()) {
        const facts = await loadAccountLinkFacts(account.user_sub);
        if (facts.memberships.length > 1) {
          return "";
        }
      }
      return issueAuthToken(account.id, "RESET", RESET_MINUTES / 60, null);
    });
    if (!token) {
      return Response.json({ ok: true, message, emailDelivery: true }, { headers: { "cache-control": "private, no-store" } });
    }
    const url = resetUrl(token);
    const intro = account.password_set
      ? "Use this link to choose a new CypressBound password."
      : "Use this link to set your CypressBound password for the first time.";
    const store = await staffMailStore(null, account.user_sub);
    const footer = [store.name, store.address].filter(Boolean).join("\n");
    await sendStaffMail({
      to: account.email,
      subject: account.password_set ? "Reset your CypressBound password" : "Set your CypressBound password",
      text: `${intro}\n\n${url}\n\n${footer}`,
      html: staffMailHtml({
        heading: account.password_set ? "Reset your password" : "Set your password",
        intro,
        actionLabel: account.password_set ? "Reset password" : "Set your password",
        actionUrl: url,
        storeName: store.name,
        storeAddress: store.address,
      }),
    });
  }
  return Response.json({ ok: true, message, emailDelivery: true }, { headers: { "cache-control": "private, no-store" } });
}

const BLOCKED_LINK = "This link can no longer be used. That account now has access at another store, is an owner or manager, or has already signed in. Sign in if you already have a password, or ask the store owner for help.";

export async function consumePasswordToken(token: string, password: string): Promise<Response> {
  if (!passwordLooksValid(password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  const passwordHash = await hashPassword(password);
  const tokenHash = hashToken(token);
  const result = await withTransaction(async () => {
    const factsRow = await sqlOne<{
      email: string;
      user_sub: string;
      store_id: string | null;
      purpose: "INVITE" | "RESET";
      usable: boolean;
    }>(
      `select email, user_sub, store_id::text as store_id, purpose, usable
         from app_private.staff_token_redeem_facts($1)`,
      [tokenHash],
    );
    if (!factsRow?.email) return "invalid";
    await lockAccountEmail(factsRow.email);
    const lockedFacts = await sqlOne<{ usable: boolean }>(
      `select usable from app_private.staff_token_redeem_facts($1)`,
      [tokenHash],
    );
    if (!lockedFacts?.usable) return "invalid";
    if (factsRow.store_id) {
      const facts = await loadAccountLinkFacts(factsRow.user_sub);
      if (!canRedeemStoreLink({
        storeId: factsRow.store_id,
        purpose: factsRow.purpose,
        memberships: facts.memberships,
        neverSignedIn: facts.neverSignedIn,
      })) {
        const account = await accountBySub(factsRow.user_sub);
        if (account) await sql(`select app_private.staff_revoke_account_tokens($1::uuid)`, [account.id]);
        return "blocked";
      }
    }
    const row = await sqlOne<{ result: string }>(
      `select app_private.staff_consume_password_token($1, $2) as result`,
      [tokenHash, passwordHash],
    );
    return row?.result ?? "invalid";
  });
  if (result === "blocked") {
    return Response.json({ error: BLOCKED_LINK }, { status: 400 });
  }
  if (result !== "ok") {
    return Response.json({ error: "That reset link is no longer valid. Ask for a new one." }, { status: 400 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}

export async function setSignedInPassword(request: Request, password: string, currentPassword = ""): Promise<Response> {
  const staff = await readStaffSession(request);
  const identity = staff ? null : await resolveRequestIdentity(request);
  if (!staff && identity instanceof Response) return identity;
  const userSub = staff?.user_sub ?? (identity && !(identity instanceof Response) ? identity.sub : "");
  if (!passwordLooksValid(password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  await ensureOwnerStaffAccount();
  let account = await accountBySub(userSub);
  if (!account && identity && !(identity instanceof Response) && identity.email) {
    const email = normalizeEmail(identity.email);
    await sql(
      `select app_private.staff_insert_account($1, $2, $3)`,
      [email, userSub, usableStaffName(identity.name) || email],
    );
    account = await accountBySub(userSub);
  }
  if (!account || account.status !== "ACTIVE") {
    return Response.json({ error: "Sign in with a CypressBound store account." }, { status: 401 });
  }
  if (account.password_set) {
    const storedHash = await passwordHashForVerify(account.id);
    const matched = await verifyPassword(currentPassword, storedHash);
    if (!matched) {
      return Response.json({ error: "Enter your current password to change it." }, { status: 400 });
    }
  }
  const passwordHash = await hashPassword(password);
  await sql(`select app_private.staff_set_password($1::uuid, $2)`, [account.id, passwordHash]);
  const token = await issueSession(account.id);
  const headers = new Headers({ "cache-control": "private, no-store", "content-type": "application/json" });
  headers.append("set-cookie", staffCookie(request, token, SESSION_DAYS * 24 * 60 * 60));
  headers.append("set-cookie", signedOutCookie(request, false));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

export async function inviteStaff(input: {
  request: Request;
  storeId: string;
  invitedBy: string;
  callerRole: string;
  emailRaw: string;
  displayName: string;
  role: string;
}): Promise<{ ok: true; path?: string; existingAccount?: boolean; passwordSet?: boolean } | Response> {
  const email = normalizeEmail(input.emailRaw);
  if (!email.includes("@")) return Response.json({ error: "Enter a staff email address." }, { status: 400 });
  if (input.role !== "CO_OWNER_MANAGER" && input.role !== "CLERK") {
    return Response.json({ error: "Choose manager or clerk." }, { status: 400 });
  }
  if (input.callerRole !== "OWNER" && input.callerRole !== "CO_OWNER_MANAGER") {
    return Response.json({ error: "Only an owner or manager can invite staff." }, { status: 403 });
  }
  if (input.role === "CO_OWNER_MANAGER" && input.callerRole !== "OWNER") {
    return Response.json({ error: "Only the owner can invite a manager." }, { status: 403 });
  }
  const claimed = await withTransaction(async () => {
    await lockAccountEmail(email);
    const userSub = `staff:${randomBytes(12).toString("hex")}`;
    const row = await sqlOne<StaffAccount & { created: boolean }>(
      `select id, email, user_sub, display_name, password_set, status, created
         from app_private.staff_claim_invite_account($1, $2, $3)`,
      [email, userSub, input.displayName || email],
    );
    if (!row) return { error: Response.json({ error: "Could not add that staff member." }, { status: 500 }) };
    if (row.status !== "ACTIVE") {
      return { error: Response.json({ error: "That staff account is turned off." }, { status: 400 }) };
    }
    if (singleStorePilotOn()) {
      const facts = await loadAccountLinkFacts(row.user_sub);
      if (belongsToAnotherStore(facts.memberships, input.storeId)) {
        return { error: Response.json({ error: PILOT_OTHER_STORE }, { status: 409 }) };
      }
    }
    const existing = await sqlOne<{ role: string }>(
      `select role from store_memberships where user_sub = $1 and store_id = $2`,
      [row.user_sub, input.storeId],
    );
    if (existing?.role === "OWNER") {
      return { error: Response.json({ error: "The store owner already has access. Invite a manager or clerk." }, { status: 400 }) };
    }
    if (row.user_sub === input.invitedBy) {
      return { error: Response.json({ error: "You cannot invite your own account." }, { status: 403 }) };
    }
    const pending = await sqlOne<{ result: string }>(
      `select app_private.staff_upsert_pending_invite($1::uuid, $2, $3, $4, $5) as result`,
      [input.storeId, row.user_sub, input.role, input.displayName || row.display_name || email, input.callerRole],
    );
    if (pending?.result === "owner") {
      return { error: Response.json({ error: "The store owner already has access. Invite a manager or clerk." }, { status: 400 }) };
    }
    if (pending?.result === "already_active") {
      return { error: Response.json({ error: "That person already has access to this store." }, { status: 400 }) };
    }
    if (pending?.result === "disabled") {
      return { error: Response.json({ error: "That person is turned off. Use Turn access back on." }, { status: 400 }) };
    }
    if (pending?.result === "forbidden_role") {
      return { error: Response.json({ error: "You cannot change that person's role with an invite." }, { status: 403 }) };
    }
    if (pending?.result !== "pending") {
      return { error: Response.json({ error: "Could not add that staff member." }, { status: 500 }) };
    }
    await sql(
      `select app_private.staff_record_invite($1::uuid, $2::uuid, $3, $4, $5)`,
      [input.storeId, row.id, email, input.role, input.invitedBy],
    );
    const allowed = await accountLinkAllowed({
      callerSub: input.invitedBy,
      callerRole: input.callerRole,
      targetSub: row.user_sub,
      storeId: input.storeId,
      createdByThisInvite: row.created,
      issueKind: "invite",
    });
    if (!allowed) return { account: row, path: undefined as string | undefined };
    const token = await issueAuthToken(row.id, "INVITE", INVITE_HOURS, input.storeId);
    return { account: row, path: `/reset-password?token=${encodeURIComponent(token)}` };
  });
  if ("error" in claimed && claimed.error) return claimed.error;
  const account = claimed.account;
  if (!account) return Response.json({ error: "Could not add that staff member." }, { status: 500 });
  if (!claimed.path) {
    return { ok: true, existingAccount: true, passwordSet: account.password_set };
  }
  const url = `${staffLinkOrigin()}${claimed.path}`;
  if (staffEmailDeliveryEnabled()) {
    const store = await staffMailStore(input.storeId);
    const footer = [store.name, store.address].filter(Boolean).join("\n");
    await sendStaffMail({
      storeId: input.storeId,
      to: email,
      subject: "You are invited to CypressBound",
      text: `Set your password to join the store.\n\n${url}\n\n${footer}`,
      html: staffMailHtml({
        heading: "Set your password",
        intro: "You were invited to CypressBound. Use this link to set your password.",
        actionLabel: "Set your password",
        actionUrl: url,
        storeName: store.name,
        storeAddress: store.address,
      }),
    });
    return { ok: true };
  }
  return { ok: true, path: claimed.path };
}

export { GENERIC_SIGN_IN, GENERIC_RESET, IN_PERSON_RESET };
