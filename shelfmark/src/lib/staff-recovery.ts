// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHmac } from "node:crypto";
import { sql, sqlOne } from "./db";
import { clientIp, takePersistedRateLimit } from "./rate-limit";
import { singleStorePilotOn } from "./pilot";
import { deriveSigningKey } from "./secrets";
import {
  consumePasswordToken,
  ensureOwnerStaffAccount,
  hashPassword,
  issueRecoveryResetToken,
  normalizeEmail,
  passwordLooksValid,
  readStaffSession,
  resolveRequestIdentity,
  staffAccessAllowed,
  verifyPassword,
} from "./staff-auth";

export const RECOVERY_QUESTIONS = [
  { key: "birth_city", label: "What city were you born in?" },
  { key: "first_school", label: "What was the name of your first school?" },
  { key: "first_pet", label: "What was the name of your first pet?" },
  { key: "childhood_street", label: "What street did you grow up on?" },
  { key: "favorite_book", label: "What is the title of a favorite book?" },
] as const;

export type RecoveryQuestionKey = (typeof RECOVERY_QUESTIONS)[number]["key"];

const QUESTION_LABEL = new Map(RECOVERY_QUESTIONS.map((item) => [item.key, item.label]));
const VERIFY_FAIL = "Those answers did not match.";
const DUMMY_HASH = "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export function normalizeRecoveryAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function recoveryQuestionLabel(key: string): string {
  return QUESTION_LABEL.get(key as RecoveryQuestionKey) ?? "";
}

function isQuestionKey(value: string): value is RecoveryQuestionKey {
  return QUESTION_LABEL.has(value as RecoveryQuestionKey);
}

async function accountByEmail(email: string) {
  return sqlOne<{ id: string; user_sub: string; status: string; password_set: boolean }>(
    `select id, user_sub, status, password_set from app_private.staff_account_by_email($1)`,
    [email],
  );
}

async function accountBySub(userSub: string) {
  return sqlOne<{ id: string; user_sub: string; status: string; password_set: boolean }>(
    `select id, user_sub, status, password_set from app_private.staff_account_by_sub($1)`,
    [userSub],
  );
}

async function membershipCount(userSub: string): Promise<number> {
  const rows = await sql<{ store_id: string | null }>(
    `select store_id::text as store_id from app_private.staff_account_link_facts($1)`,
    [userSub],
  );
  return rows.filter((row) => row.store_id).length;
}

async function recoveryAllowed(userSub: string): Promise<boolean> {
  if (!(await staffAccessAllowed(userSub))) return false;
  if (!singleStorePilotOn()) return true;
  return (await membershipCount(userSub)) <= 1;
}

function decoyRecoveryQuestions(email: string): Array<{ key: string; label: string }> {
  const secret = deriveSigningKey("cypressbound:staff-recovery-decoy:v1");
  const digest = createHmac("sha256", secret).update(email).digest();
  const first = digest[0]! % RECOVERY_QUESTIONS.length;
  let second = digest[1]! % (RECOVERY_QUESTIONS.length - 1);
  if (second >= first) second += 1;
  return [RECOVERY_QUESTIONS[first]!, RECOVERY_QUESTIONS[second]!].map((item) => ({ key: item.key, label: item.label }));
}

function recoveryLookupResponse(questions: Array<{ key: string; label: string }>): Response {
  return Response.json({
    ok: true,
    configured: true,
    questions,
  }, { headers: { "cache-control": "private, no-store" } });
}

export async function loadRecoveryQuestions(request: Request, emailRaw: string): Promise<Response> {
  const email = normalizeEmail(emailRaw);
  const ip = clientIp(request);
  const ipOk = await takePersistedRateLimit(`staff-recovery-ip:${ip}`, 5, Date.now(), 60 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-recovery-email:${email || "blank"}`, 5, Date.now(), 60 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many reset tries. Wait a bit and try again." }, { status: 429 });
  }
  await ensureOwnerStaffAccount();
  const account = email ? await accountByEmail(email) : null;
  if (!account || account.status !== "ACTIVE" || !(await recoveryAllowed(account.user_sub))) {
    return recoveryLookupResponse(decoyRecoveryQuestions(email || "blank"));
  }
  const rows = await sql<{ slot_no: number; question_key: string }>(
    `select slot_no, question_key from app_private.staff_recovery_question_keys($1)`,
    [email],
  );
  if (rows.length < 2) {
    return recoveryLookupResponse(decoyRecoveryQuestions(email));
  }
  return recoveryLookupResponse(rows.map((row) => ({ key: row.question_key, label: recoveryQuestionLabel(row.question_key) })));
}

export async function resetPasswordWithRecovery(request: Request, input: {
  email: string;
  answers: string[];
  password: string;
}): Promise<Response> {
  const email = normalizeEmail(input.email);
  const ip = clientIp(request);
  const ipOk = await takePersistedRateLimit(`staff-recovery-ip:${ip}`, 5, Date.now(), 60 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-recovery-verify-email:${email || "blank"}`, 5, Date.now(), 60 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many reset tries. Wait a bit and try again." }, { status: 429 });
  }
  if (!passwordLooksValid(input.password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  await ensureOwnerStaffAccount();
  const account = email ? await accountByEmail(email) : null;
  const rows = account && account.status === "ACTIVE" && (await recoveryAllowed(account.user_sub))
    ? await sql<{ slot_no: number; question_key: string; answer_hash: string }>(
      `select slot_no, question_key, answer_hash from app_private.staff_recovery_answer_hashes($1)`,
      [email],
    )
    : [];
  const answers = input.answers.map((answer) => normalizeRecoveryAnswer(answer));
  let matched = rows.length >= 2 && answers.length === rows.length;
  const checks = rows.length >= 2 ? rows : [{ answer_hash: DUMMY_HASH }, { answer_hash: DUMMY_HASH }];
  for (let index = 0; index < checks.length; index += 1) {
    const answer = answers[index] || "";
    const ok = answer.length >= 2 && (await verifyPassword(answer, checks[index]?.answer_hash ?? DUMMY_HASH));
    if (!ok) matched = false;
  }
  if (!matched || !account) {
    return Response.json({ error: VERIFY_FAIL }, { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  const token = await issueRecoveryResetToken(account.id);
  return consumePasswordToken(token, input.password);
}

export async function readSignedInRecovery(request: Request): Promise<Response> {
  const staff = await readStaffSession(request);
  const identity = staff ? null : await resolveRequestIdentity(request);
  if (!staff && identity instanceof Response) return identity;
  const userSub = staff?.user_sub ?? (identity && !(identity instanceof Response) ? identity.sub : "");
  await ensureOwnerStaffAccount();
  const account = userSub ? await accountBySub(userSub) : null;
  if (!account || account.status !== "ACTIVE") {
    return Response.json({ error: "Sign in with a CypressBound store account." }, { status: 401 });
  }
  const rows = await sql<{ slot_no: number; question_key: string }>(
    `select slot_no, question_key from app_private.staff_recovery_keys_for_account($1::uuid)`,
    [account.id],
  );
  return Response.json({
    configured: rows.length >= 2,
    password_set: account.password_set,
    questions: rows.map((row) => ({ key: row.question_key, label: recoveryQuestionLabel(row.question_key) })),
    choices: RECOVERY_QUESTIONS,
  }, { headers: { "cache-control": "private, no-store" } });
}

export async function saveSignedInRecovery(request: Request, input: {
  questions: Array<{ key: string; answer: string }>;
  currentPassword: string;
}): Promise<Response> {
  const staff = await readStaffSession(request);
  const identity = staff ? null : await resolveRequestIdentity(request);
  if (!staff && identity instanceof Response) return identity;
  const userSub = staff?.user_sub ?? (identity && !(identity instanceof Response) ? identity.sub : "");
  await ensureOwnerStaffAccount();
  const account = userSub ? await accountBySub(userSub) : null;
  if (!account || account.status !== "ACTIVE") {
    return Response.json({ error: "Sign in with a CypressBound store account." }, { status: 401 });
  }
  const existing = await sql<{ question_key: string }>(
    `select question_key from app_private.staff_recovery_keys_for_account($1::uuid)`,
    [account.id],
  );
  const ip = clientIp(request);
  const ipOk = await takePersistedRateLimit(`staff-recovery-password-ip:${ip}`, 5, Date.now(), 60 * 60_000);
  const userOk = await takePersistedRateLimit(`staff-recovery-password-user:${account.id}`, 5, Date.now(), 60 * 60_000);
  if (!ipOk || !userOk) {
    return Response.json({ error: "Too many password tries. Wait a bit and try again." }, { status: 429 });
  }
  if (!account.password_set) {
    return Response.json({ error: "Set your password before saving recovery questions." }, { status: 400 });
  }
  const storedHash = await sqlOne<{ hash: string | null }>(
    `select app_private.staff_password_hash_for_verify($1::uuid) as hash`,
    [account.id],
  );
  const matched = await verifyPassword(input.currentPassword, storedHash?.hash ?? null);
  if (!matched) {
    return Response.json({
      error: existing.length >= 2
        ? "Enter your current password to change recovery questions."
        : "Enter your current password to save recovery questions.",
    }, { status: 400 });
  }
  if (input.questions.length < 2 || input.questions.length > 3) {
    return Response.json({ error: "Choose two or three recovery questions." }, { status: 400 });
  }
  const keys: string[] = [];
  const hashes: string[] = [];
  for (const item of input.questions) {
    const key = item.key.trim();
    const answer = normalizeRecoveryAnswer(item.answer);
    if (!isQuestionKey(key) || keys.includes(key) || answer.length < 2 || answer.length > 80) {
      return Response.json({ error: "Choose two or three different questions and enter an answer for each." }, { status: 400 });
    }
    keys.push(key);
    hashes.push(await hashPassword(answer));
  }
  const saved = await sqlOne<{ result: string }>(
    `select app_private.staff_replace_recovery_questions($1::uuid, $2::text[], $3::text[]) as result`,
    [account.id, keys, hashes],
  );
  if (saved?.result !== "ok") {
    return Response.json({ error: "Could not save those recovery questions." }, { status: 400 });
  }
  return Response.json({ ok: true, configured: true }, { headers: { "cache-control": "private, no-store" } });
}
