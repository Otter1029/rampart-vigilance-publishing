// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { afterEach, describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext } from "../src/lib/tenant-context";
import { ensureFlagshipAaronOwner, ensureOwnerStaffAccount, hashPassword, OWNER_LOGIN_EMAIL } from "../src/lib/staff-auth";
import { resetPersistedRateLimits } from "../src/lib/rate-limit";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie?.() ?? [];
  const session = raw.find((value) => value.startsWith("cypressbound_staff="));
  return session?.split(";")[0] ?? "";
}

async function restoreOwner() {
  await sql(`reset role`).catch(() => undefined);
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (flagship) {
    const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
    if (!member) {
      await sql(
        `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
        ["user:dev", flagship.id, "Dev Viewer"],
      );
    }
  }
  await ensureOwnerStaffAccount();
  await ensureFlagshipAaronOwner();
  const account = await sqlOne<{ id: string }>(`select id from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
  await sql(`update staff_accounts set password_hash = $2, password_set_at = now(), status = 'ACTIVE' where id = $1`, [
    account!.id,
    await hashPassword("printed-page-owner"),
  ]);
  await sql(`delete from staff_recovery_questions where account_id = $1`, [account!.id]).catch(() => undefined);
  return account!.id;
}

async function signIn(): Promise<string> {
  const { POST } = await import("../src/app/api/auth/sign-in/route");
  const response = await POST(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
  }));
  expect(response.status).toBe(200);
  return cookieFrom(response);
}

afterEach(async () => {
  await resetPersistedRateLimits();
  await restoreOwner();
});

describe("staff recovery questions", () => {
  it("stores hashed answers and resets a password after a matching check", async () => {
    await restoreOwner();
    await resetPersistedRateLimits();
    const cookie = await signIn();
    const { POST: save } = await import("../src/app/api/auth/recovery-questions/route");
    const saved = await save(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "save",
        current_password: "printed-page-owner",
        questions: [
          { key: "birth_city", answer: "  Ingram " },
          { key: "first_pet", answer: "Scout" },
        ],
      }),
    }));
    expect(saved.status).toBe(200);

    await sql(`reset role`).catch(() => undefined);
    clearTenantContext();
    const stored = await sql<{ answer_hash: string; question_key: string }>(
      `select answer_hash, question_key from staff_recovery_questions order by slot_no`,
    );
    expect(stored).toHaveLength(2);
    expect(stored.every((row) => row.answer_hash.startsWith("scrypt$"))).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("ingram");
    expect(JSON.stringify(stored)).not.toContain("Scout");

    const forced = await sqlOne<{ forced: boolean }>(
      `select relforcerowsecurity as forced from pg_class where relname = 'staff_recovery_questions'`,
    );
    expect(forced?.forced).toBe(true);

    await sql(`set role cypressbound_app`);
    await expect(sql(`select answer_hash from staff_recovery_questions`)).rejects.toThrow();
    await sql(`reset role`);
    clearTenantContext();

    const { POST: lookup } = await import("../src/app/api/auth/recovery-questions/route");
    const shown = await lookup(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL }),
    }));
    const shownBody = await shown.json() as { configured: boolean; questions: Array<{ label: string }> };
    expect(shownBody.configured).toBe(true);
    expect(shownBody.questions.map((item) => item.label)).toEqual([
      "What city were you born in?",
      "What was the name of your first pet?",
    ]);
    expect(JSON.stringify(shownBody)).not.toContain("answer");

    const unknown = await lookup(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "nobody@example.com" }),
    }));
    const unknownBody = await unknown.json() as { configured: boolean; questions: Array<{ label: string }> };
    expect(unknownBody.configured).toBe(true);
    expect(unknownBody.questions).toHaveLength(2);

    const { POST: reset } = await import("../src/app/api/auth/recovery-reset/route");
    const wrong = await reset(new Request("http://127.0.0.1:43123/api/auth/recovery-reset", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, answers: ["austin", "scout"], password: "new-owner-password" }),
    }));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: "Those answers did not match." });

    const missing = await reset(new Request("http://127.0.0.1:43123/api/auth/recovery-reset", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: "nobody@example.com", answers: ["austin", "scout"], password: "new-owner-password" }),
    }));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: "Those answers did not match." });

    const ok = await reset(new Request("http://127.0.0.1:43123/api/auth/recovery-reset", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, answers: ["INGRAM", " scout "], password: "new-owner-password" }),
    }));
    expect(ok.status).toBe(200);

    const { POST: signInRoute } = await import("../src/app/api/auth/sign-in/route");
    const oldPassword = await signInRoute(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "printed-page-owner" }),
    }));
    expect(oldPassword.status).toBe(401);
    const newPassword = await signInRoute(new Request("http://127.0.0.1:43123/api/auth/sign-in", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: OWNER_LOGIN_EMAIL, password: "new-owner-password" }),
    }));
    expect(newPassword.status).toBe(200);
  });

  it("requires the current password before recovery questions can be changed", async () => {
    await restoreOwner();
    const cookie = await signIn();
    const { POST } = await import("../src/app/api/auth/recovery-questions/route");
    const first = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "save",
        questions: [
          { key: "first_school", answer: "Ingram" },
          { key: "favorite_book", answer: "Charlotte" },
        ],
      }),
    }));
    expect(first.status).toBe(400);
    const initial = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "save",
        current_password: "printed-page-owner",
        questions: [
          { key: "first_school", answer: "Ingram" },
          { key: "favorite_book", answer: "Charlotte" },
        ],
      }),
    }));
    expect(initial.status).toBe(200);
    const denied = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "save",
        current_password: "wrong-password",
        questions: [
          { key: "first_school", answer: "Kerrville" },
          { key: "favorite_book", answer: "Charlotte" },
        ],
      }),
    }));
    expect(denied.status).toBe(400);
    const changed = await POST(new Request("http://127.0.0.1:43123/api/auth/recovery-questions", {
      method: "POST",
      headers: headers({ cookie }),
      body: JSON.stringify({
        action: "save",
        current_password: "printed-page-owner",
        questions: [
          { key: "first_school", answer: "Kerrville" },
          { key: "favorite_book", answer: "Charlotte" },
        ],
      }),
    }));
    expect(changed.status).toBe(200);
  });

  it("keeps Aaron as an active flagship owner without removing the mapped owner", async () => {
    await restoreOwner();
    const aaron = await sqlOne<{ role: string; access_status: string; email: string }>(
      `select m.role, coalesce(m.access_status, 'ACTIVE') as access_status, a.email
         from staff_accounts a
         join store_memberships m on m.user_sub = a.user_sub
         join stores s on s.id = m.store_id
        where s.slug = 'the-printed-page-ingram'
          and a.email = 'aaron@rampartvigilancepublishing.com'`,
    );
    expect(aaron).toMatchObject({ role: "OWNER", access_status: "ACTIVE", email: "aaron@rampartvigilancepublishing.com" });
    const mapped = await sqlOne<{ email: string }>(`select email from staff_accounts where email = $1`, [OWNER_LOGIN_EMAIL]);
    expect(mapped?.email).toBe(OWNER_LOGIN_EMAIL);
  });
});
