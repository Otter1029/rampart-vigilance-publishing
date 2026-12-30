// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { customerCookie, customerPasswordNeedsRehash, hashPassword, issueCustomerSession, normalizeEmail, revokeOtherCustomerSessions, verifyPassword, withCustomer } from "@/lib/customer-auth";
import { sql } from "@/lib/db";
import { clientIp, takePersistedRateLimit } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  await ensureStoreReady();
  if (!(await takePersistedRateLimit(`customer-password:${clientIp(request)}`, 8))) {
    return Response.json({ error: "Too many sign-in attempts. Try again in a minute." }, { status: 429 });
  }
  const body = await readJson(request);
  const email = normalizeEmail(text(body.email));
  const password = text(body.password);
  const slug = text(body.store_slug);
  if (!slug) return Response.json({ error: "Choose the store for this sign-in." }, { status: 400 });
  const store = await sqlOne<{ id: string }>(`select id from app_private.open_store_by_slug($1)`, [slug]);
  if (!store || password.length < 8) return Response.json({ error: "Email and a password of at least 8 characters are required." }, { status: 400 });
  if (body.mode === "set") {
    return withCustomer(request, async (claims) => {
      await sql(
        `update customer_accounts set password_hash = $3, updated_at = now() where store_id = $1 and id = $2 and deleted_at is null`,
        [claims.store_id, claims.sub, await hashPassword(password)],
      );
      await revokeOtherCustomerSessions(claims.store_id, claims.sub, claims.sid);
      return Response.json({ ok: true });
    });
  }
  return runWithTenant({ userSub: "", storeId: store.id, role: null }, async () => {
    const account = await sqlOne<{ id: string; password_hash: string | null }>(
      `select id, password_hash from customer_accounts where store_id = $1 and email_normalized = $2 and deleted_at is null`,
      [store.id, email],
    );
    const matched = await verifyPassword(password, account?.password_hash ?? null);
    if (!account || !matched) {
      return Response.json({ error: "Email or password did not match." }, { status: 401 });
    }
    if (customerPasswordNeedsRehash(account.password_hash)) {
      await sql(
        `update customer_accounts set password_hash = $3, updated_at = now() where store_id = $1 and id = $2 and deleted_at is null and password_hash = $4`,
        [store.id, account.id, await hashPassword(password), account.password_hash],
      );
    }
    return sessionResponse(await issueCustomerSession(account.id, store.id));
  });
}

function sessionResponse(session: { access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number }) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
  headers.append("set-cookie", customerCookie("__Host-cb_customer", session.access_token, session.expires_in));
  headers.append("set-cookie", customerCookie("__Host-cb_refresh", session.refresh_token, session.refresh_expires_in));
  return new Response(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: "Bearer" }), { status: 200, headers });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
