// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { readJson, text } from "@/lib/http";
import { customerCookie, hashToken, issueCustomerSession, readCookie } from "@/lib/customer-auth";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request);
  const refresh = text(body.refresh_token) || readCookie(request, "__Host-cb_refresh");
  const row = await sqlOne<{ id: string; store_id: string; account_id: string; expires_at: string; revoked_at: string | null; store_open: boolean }>(
    `select id, store_id, account_id, expires_at, revoked_at, store_open from app_private.customer_refresh_by_hash($1)`,
    [hashToken(refresh)],
  );
  if (!row || row.revoked_at || Date.parse(row.expires_at) <= Date.now() || !row.store_open) {
    return Response.json({ error: "The refresh token is missing or no longer valid." }, { status: 401 });
  }
  const session = await runWithTenant({ userSub: "", storeId: row.store_id, role: null }, async () => {
    const rotated = await sqlOne<{ id: string }>(`update customer_refresh_tokens set revoked_at = now() where id = $1 and revoked_at is null returning id`, [row.id]);
    if (!rotated) return null;
    return issueCustomerSession(row.account_id, row.store_id);
  });
  if (!session) return Response.json({ error: "The refresh token is missing or no longer valid." }, { status: 401 });
  const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
  headers.append("set-cookie", customerCookie("__Host-cb_customer", session.access_token, session.expires_in));
  headers.append("set-cookie", customerCookie("__Host-cb_refresh", session.refresh_token, session.refresh_expires_in));
  return new Response(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: "Bearer" }), { status: 200, headers });
}
