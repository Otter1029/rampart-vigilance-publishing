// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { readJson } from "@/lib/http";
import { ipHash, requireCustomer, unsubscribeToken } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const claims = await requireCustomer(request);
  if (claims instanceof Response) return claims;
  const body = await readJson(request);
  const optIn = body.opt_in === true;
  const account = await sqlOne<{ email_normalized: string }>(
    `select email_normalized from customer_accounts where store_id = $1 and id = $2`,
    [claims.store_id, claims.sub],
  );
  if (!account) return Response.json({ error: "Account not found." }, { status: 404 });
  const token = unsubscribeToken(claims.store_id, account.email_normalized);
  await sql(`update customer_accounts set newsletter_opt_in = $3, updated_at = now() where store_id = $1 and id = $2`, [claims.store_id, claims.sub, optIn]);
  await sql(
    `insert into customer_email_consent_events (store_id, account_id, email_normalized, action, source, ip_hash, unsubscribe_token)
     values ($1,$2,$3,$4,'account_portal',$5,$6)`,
    [claims.store_id, claims.sub, account.email_normalized, optIn ? "OPT_IN" : "OPT_OUT", ipHash(request), token],
  );
  return Response.json({ ok: true, newsletter_opt_in: optIn });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
