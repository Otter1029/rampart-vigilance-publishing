// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { customerCookie, hashToken, issueCustomerSession, readCookie } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request);
  const refresh = text(body.refresh_token) || readCookie(request, "__Host-cb_refresh");
  const row = await sqlOne<{ id: string; store_id: string; account_id: string; expires_at: string; revoked_at: string | null }>(
    `select id, store_id, account_id, expires_at::text, revoked_at::text from customer_refresh_tokens where token_hash = $1`,
    [hashToken(refresh)],
  );
  if (!row || row.revoked_at || Date.parse(row.expires_at) <= Date.now()) {
    return Response.json({ error: "The refresh token is missing or no longer valid." }, { status: 401 });
  }
  const store = await sqlOne<{ id: string }>(`select id from stores where id = $1 and closed_at is null`, [row.store_id]);
  if (!store) return Response.json({ error: "The refresh token is missing or no longer valid." }, { status: 401 });
  const rotated = await sqlOne<{ id: string }>(`update customer_refresh_tokens set revoked_at = now() where id = $1 and revoked_at is null returning id`, [row.id]);
  if (!rotated) return Response.json({ error: "The refresh token is missing or no longer valid." }, { status: 401 });
  const session = await issueCustomerSession(row.account_id, row.store_id);
  const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
  headers.append("set-cookie", customerCookie("__Host-cb_customer", session.access_token, session.expires_in));
  headers.append("set-cookie", customerCookie("__Host-cb_refresh", session.refresh_token, session.refresh_expires_in));
  return new Response(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: "Bearer" }), { status: 200, headers });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
