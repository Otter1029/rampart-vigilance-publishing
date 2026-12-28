// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql } from "@/lib/db";
import { customerCookie, requireCustomer } from "@/lib/customer-auth";
import { runWithTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const claims = await requireCustomer(request);
  if (!(claims instanceof Response)) {
    await runWithTenant(
      { userSub: `customer:${claims.sub}`, storeId: claims.store_id, role: "CUSTOMER" },
      () => sql(
        `update customer_refresh_tokens
            set revoked_at = now()
          where store_id = $1 and account_id = $2 and sid = $3 and revoked_at is null`,
        [claims.store_id, claims.sub, claims.sid],
      ),
    );
  }
  const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
  headers.append("set-cookie", customerCookie("__Host-cb_customer", "", 0));
  headers.append("set-cookie", customerCookie("__Host-cb_refresh", "", 0));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
