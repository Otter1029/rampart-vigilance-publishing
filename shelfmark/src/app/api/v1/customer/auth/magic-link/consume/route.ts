// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { customerCookie, hashToken, issueCustomerSession } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request);
  const token = text(body.token);
  const row = await sqlOne<{ id: string; store_id: string; account_id: string; expires_at: string; used_at: string | null }>(
    `select id, store_id, account_id, expires_at::text, used_at::text from customer_magic_links where token_hash = $1`,
    [hashToken(token)],
  );
  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    return Response.json({ error: "That sign-in link is no longer valid." }, { status: 401 });
  }
  const consumed = await sqlOne<{ id: string }>(`update customer_magic_links set used_at = now() where id = $1 and used_at is null returning id`, [row.id]);
  if (!consumed) return Response.json({ error: "That sign-in link is no longer valid." }, { status: 401 });
  const session = await issueCustomerSession(row.account_id, row.store_id);
  const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
  headers.append("set-cookie", customerCookie("__Host-cb_customer", session.access_token, session.expires_in));
  headers.append("set-cookie", customerCookie("__Host-cb_refresh", session.refresh_token, session.refresh_expires_in));
  return new Response(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: "Bearer" }), { status: 200, headers });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
